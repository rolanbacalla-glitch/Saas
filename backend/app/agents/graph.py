"""LangGraph creative production pipeline and feedback memory updater.

Implements the four-node ``StateGraph``:
``creative_director`` -> ``music_producer`` -> ``visual_director`` -> ``memory_updater``

All reasoning and generation steps run deterministically offline by default, and
can optionally leverage external LLMs when configured. Docstrings and comments
follow British English (en-GB).
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import uuid
from typing import Any, Callable, Literal, Optional

import httpx

from app.agents.memory_store import MemoryStore
from app.agents.schemas import (
    AgentGraphState,
    MemoryUpdateResult,
    MusicOutput,
    ProductionBrief,
    ScenePrompt,
    TimestampedSection,
    UserMemoryProfile,
    VisualDirectorOutput,
)

try:
    from langgraph.graph import END, START, StateGraph  # type: ignore

    _LANGGRAPH_AVAILABLE = True
except ImportError:  # pragma: no cover - exercised only when langgraph is absent
    END = "__end__"
    START = "__start__"
    StateGraph = None
    _LANGGRAPH_AVAILABLE = False

_DEFAULT_STORE: Optional[MemoryStore] = None
_AGENT_LOGGER = logging.getLogger(__name__)


def _maybe_call_openrouter_json(system_prompt: str, user_prompt: str) -> Optional[dict[str, Any]]:
    """Call OpenRouter Chat Completions for structured JSON when OPENROUTER_API_KEY is set."""
    api_key = os.getenv("OPENROUTER_API_KEY", "").strip()
    if not api_key or api_key.lower() in {"changeme", "placeholder", "your_openrouter_api_key"}:
        return None

    base_url = os.getenv("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1").rstrip("/")
    model = os.getenv("OPENROUTER_LLM_MODEL", "meta-llama/llama-3.3-70b-instruct:free")
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "HTTP-Referer": "https://sonovio.rolanbacalla.online",
        "X-Title": "Sonovio AI Music & Video Studio",
    }
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "response_format": {"type": "json_object"},
        "temperature": 0.7,
    }
    try:
        with httpx.Client(timeout=20.0) as client:
            resp = client.post(f"{base_url}/chat/completions", json=payload, headers=headers)
            resp.raise_for_status()
            content = resp.json()["choices"][0]["message"]["content"]
            return json.loads(content)
    except Exception as exc:  # pragma: no cover - network fallback
        _AGENT_LOGGER.warning("OpenRouter LLM call failed (%s); falling back to deterministic agent.", exc)
        return None

_KNOWN_STYLE_KEYWORDS: tuple[str, ...] = (
    "synthwave",
    "cyberpunk",
    "cinematic",
    "ambient",
    "lofi",
    "lo-fi",
    "orchestral",
    "electronic",
    "indie",
    "rock",
    "jazz",
    "acoustic",
    "techno",
    "house",
    "hip-hop",
    "dream pop",
    "darkwave",
    "folk",
    "minimalist",
)

_KNOWN_COLOUR_KEYWORDS: tuple[str, ...] = (
    "neon cyan",
    "electric magenta",
    "deep indigo",
    "warm amber",
    "burnt orange",
    "emerald green",
    "crimson",
    "gold",
    "silver",
    "pastel",
    "monochrome",
    "teal",
    "violet",
)

_CAMERA_MOVEMENTS: tuple[str, ...] = (
    "slow establishing push-in on wide anamorphic lens",
    "smooth lateral tracking shot following the subject",
    "dynamic 180-degree orbital crane sweep",
    "gentle atmospheric pull-back fading into horizon",
)


def _get_store(memory_store: Optional[MemoryStore]) -> MemoryStore:
    """Return the supplied MemoryStore or a process-level default instance."""
    global _DEFAULT_STORE
    if memory_store is not None:
        return memory_store
    if _DEFAULT_STORE is None:
        _DEFAULT_STORE = MemoryStore()
    return _DEFAULT_STORE


def _strip_disliked_phrases(text: str, disliked_elements: list[str]) -> str:
    """Remove disliked words or phrases cleanly while preserving punctuation."""
    cleaned = text
    for term in disliked_elements:
        item = term.strip()
        if not item:
            continue
        pattern = re.compile(rf"\b{re.escape(item)}\b", re.IGNORECASE)
        cleaned = pattern.sub("", cleaned)
    cleaned = re.sub(r"\s{2,}", " ", cleaned)
    cleaned = re.sub(r"\s+([,.;:!?])", r"\1", cleaned)
    cleaned = re.sub(r",\s*,+", ",", cleaned)
    return cleaned.strip(" ,")


def _contains_disliked(text: str, disliked_elements: list[str]) -> bool:
    """Check whether any disliked element appears as a whole term in text."""
    lowered = text.lower()
    for term in disliked_elements:
        cleaned = term.strip().lower()
        if not cleaned:
            continue
        if re.search(rf"\b{re.escape(cleaned)}\b", lowered):
            return True
    return False


def _infer_bpm(prompt: str, bpm_range: tuple[int, int]) -> int:
    """Select a production BPM aligned with user memory and prompt energy."""
    low, high = bpm_range
    midpoint = (low + high) // 2
    lowered = prompt.lower()

    explicit_match = re.search(r"\b(\d{2,3})\s*bpm\b", lowered)
    if explicit_match:
        explicit_bpm = int(explicit_match.group(1))
        return max(40, min(240, explicit_bpm))

    if any(k in lowered for k in ("drum and bass", "dnb", "frenetic", "intense", "rave")):
        return min(240, max(midpoint, high))
    if any(k in lowered for k in ("energetic", "upbeat", "fast", "driving", "techno", "synthwave")):
        return min(high, midpoint + max(4, (high - low) // 3))
    if any(k in lowered for k in ("slow", "ambient", "calm", "ballad", "chill", "lofi", "lo-fi")):
        return max(low, midpoint - max(4, (high - low) // 3))
    return midpoint


def _extract_styles_from_prompt(prompt: str, user_memory: UserMemoryProfile) -> list[str]:
    """Combine prompt cues and liked user styles while excluding disliked elements."""
    lowered = prompt.lower()
    candidates: list[str] = []

    for kw in _KNOWN_STYLE_KEYWORDS:
        if kw in lowered and kw not in candidates:
            candidates.append(kw)

    for style in user_memory.liked_styles:
        if style.lower() not in [c.lower() for c in candidates]:
            candidates.append(style)

    if not candidates:
        candidates = ["cinematic", "atmospheric", "modern production"]

    filtered = [
        item for item in candidates if not _contains_disliked(item, user_memory.disliked_elements)
    ]
    return filtered or ["clean contemporary"]


def _extract_palette(prompt: str, user_memory: UserMemoryProfile) -> list[str]:
    """Assemble a visual colour palette from memory and prompt cues."""
    lowered = prompt.lower()
    palette: list[str] = list(user_memory.preferred_colour_palette)

    for colour in _KNOWN_COLOUR_KEYWORDS:
        if colour in lowered and colour.lower() not in [p.lower() for p in palette]:
            palette.append(colour)

    if not palette:
        palette = ["deep slate", "warm amber", "silver highlight"]

    filtered = [
        colour for colour in palette if not _contains_disliked(colour, user_memory.disliked_elements)
    ]
    return filtered or ["natural balanced tones"]


def _derive_character_key_and_seed(
    prompt: str,
    user_memory: UserMemoryProfile,
) -> tuple[str, str]:
    """Resolve an existing character seed for continuity or mint a deterministic one."""
    lowered = prompt.lower()
    for char_key, seed in user_memory.character_seeds.items():
        if char_key.lower() in lowered:
            return char_key, seed

    if user_memory.character_seeds:
        first_key = next(iter(user_memory.character_seeds))
        return first_key, user_memory.character_seeds[first_key]

    words = [w for w in re.findall(r"[a-zA-Z]+", prompt) if len(w) > 3]
    char_key = words[0].lower() if words else "protagonist"
    digest = hashlib.sha256(f"{char_key}:{prompt.lower()}".encode("utf-8")).hexdigest()[:8]
    return char_key, f"seed-{digest}"


def _build_safe_style_tags(
    styles: list[str],
    bpm: int,
    disliked_elements: list[str],
    max_len: int = 120,
) -> str:
    """Build a comma-separated style string strictly <= 120 characters."""
    raw_tokens = [*styles, f"{bpm} bpm", "studio mix", "crisp mastering"]
    clean_tokens: list[str] = []
    seen: set[str] = set()

    for token in raw_tokens:
        stripped = _strip_disliked_phrases(token, disliked_elements)
        key = stripped.lower()
        if stripped and key not in seen and not _contains_disliked(stripped, disliked_elements):
            seen.add(key)
            clean_tokens.append(stripped)

    if not clean_tokens:
        clean_tokens = [f"{bpm} bpm", "instrumental"]

    result = ""
    for token in clean_tokens:
        candidate = token if not result else f"{result}, {token}"
        if len(candidate) <= max_len:
            result = candidate
        else:
            break

    if not result:
        result = clean_tokens[0][:max_len].strip()
    return result


def creative_director_node(
    state: AgentGraphState,
    memory_store: Optional[MemoryStore] = None,
) -> dict[str, Any]:
    """Node 1: Retrieve user memory & similar projects and author the ProductionBrief."""
    store = _get_store(memory_store)
    user_id = state["user_id"]
    prompt = state["prompt"].strip()
    aspect_ratio: Literal["16:9", "9:16"] = state.get("aspect_ratio", "16:9")

    user_memory = state.get("user_memory") or store.get_user_memory(user_id)
    similar_projects = state.get("similar_projects")
    if similar_projects is None:
        similar_projects = store.search_similar_projects(user_id, prompt, limit=3)

    bpm = _infer_bpm(prompt, user_memory.preferred_bpm_range)
    styles = _extract_styles_from_prompt(prompt, user_memory)
    palette = _extract_palette(prompt, user_memory)

    safe_prompt_motif = _strip_disliked_phrases(prompt, user_memory.disliked_elements) or "ambient journey"
    title_words = [word.capitalize() for word in re.findall(r"[a-zA-Z0-9]+", safe_prompt_motif)[:5]]
    title = " ".join(title_words) if title_words else "Studio Production"
    musical_arc = (
        f"Opens softly in {', '.join(styles[:2])}, locks into a {bpm} BPM groove, "
        "swells into a wide chorus climax, and resolves cleanly."
    )
    visual_theme = f"{safe_prompt_motif} framed in {aspect_ratio} with {', '.join(palette[:3])}"

    llm_brief = _maybe_call_openrouter_json(
        "You are a Creative Director for a music video studio. Return JSON with keys: title, bpm (int 50-190), musical_arc, visual_theme.",
        f"Prompt: {safe_prompt_motif}\nLiked styles: {user_memory.liked_styles}\nDisliked: {user_memory.disliked_elements}\nAspect ratio: {aspect_ratio}",
    )
    if llm_brief:
        if isinstance(llm_brief.get("title"), str) and llm_brief["title"].strip():
            title = _strip_disliked_phrases(llm_brief["title"], user_memory.disliked_elements) or title
        if isinstance(llm_brief.get("bpm"), int) and 50 <= llm_brief["bpm"] <= 190:
            bpm = llm_brief["bpm"]
        if isinstance(llm_brief.get("musical_arc"), str) and llm_brief["musical_arc"].strip():
            musical_arc = _strip_disliked_phrases(llm_brief["musical_arc"], user_memory.disliked_elements) or musical_arc
        if isinstance(llm_brief.get("visual_theme"), str) and llm_brief["visual_theme"].strip():
            visual_theme = _strip_disliked_phrases(llm_brief["visual_theme"], user_memory.disliked_elements) or visual_theme

    sections = [
        TimestampedSection(
            section_name="Intro",
            start_sec=0.0,
            end_sec=6.0,
            mood="atmospheric build",
            description=f"Establish {safe_prompt_motif} with understated textures.",
        ),
        TimestampedSection(
            section_name="Verse",
            start_sec=6.0,
            end_sec=16.0,
            mood="narrative momentum",
            description=f"Introduce steady {bpm} BPM pulse and core motif.",
        ),
        TimestampedSection(
            section_name="Chorus",
            start_sec=16.0,
            end_sec=26.0,
            mood="anthemic peak",
            description=f"Full {styles[0]} arrangement with heightened emotional lift.",
        ),
        TimestampedSection(
            section_name="Outro",
            start_sec=26.0,
            end_sec=32.0,
            mood="reflective resolution",
            description="Gradual taper leaving a memorable harmonic tail.",
        ),
    ]

    brief = ProductionBrief(
        title=title,
        sections=sections,
        bpm=bpm,
        musical_arc=musical_arc,
        visual_theme=visual_theme,
        aspect_ratio=aspect_ratio,
        colour_palette=palette,
        total_duration_sec=32.0,
    )

    return {
        "user_memory": user_memory,
        "similar_projects": similar_projects,
        "production_brief": brief,
    }


def music_producer_node(state: AgentGraphState) -> dict[str, Any]:
    """Node 2: Translate the ProductionBrief into constrained Suno-ready MusicOutput."""
    brief = state["production_brief"]
    assert brief is not None, "production_brief must be populated before music_producer."

    user_memory = state.get("user_memory") or UserMemoryProfile()
    prompt = state["prompt"]
    styles = _extract_styles_from_prompt(prompt, user_memory)

    style_tags = _build_safe_style_tags(
        styles=styles,
        bpm=brief.bpm,
        disliked_elements=user_memory.disliked_elements,
        max_len=120,
    )

    motif = _strip_disliked_phrases(prompt, user_memory.disliked_elements) or "midnight skyline"
    palette_phrase = (
        _strip_disliked_phrases(", ".join(brief.colour_palette[:2]), user_memory.disliked_elements)
        or "silver light"
    )

    raw_lyrics = "\n".join(
        [
            "[Intro]",
            f"(Soft pulse at {brief.bpm} BPM, drifting through {palette_phrase})",
            "",
            "[Verse]",
            f"Shadows move across the {motif},",
            "Every signal hums beneath the quiet sky,",
            f"Following the rhythm of {brief.title.lower()},",
            "Holding steady as the frames roll by.",
            "",
            "[Chorus]",
            f"Rise into the glow of {palette_phrase},",
            f"Feel the heartbeat of {motif} ignite,",
            "Every echo carries us forward now,",
            "Shining clearly through the endless night.",
            "",
            "[Outro]",
            f"(Fading {styles[0]} chords, echoing {motif} into silence)",
        ]
    )

    safe_lyrics = _strip_disliked_phrases(raw_lyrics, user_memory.disliked_elements)

    llm_music = _maybe_call_openrouter_json(
        (
            "You are a Music Producer. Return JSON with keys: style_tags (<=120 chars, comma-separated) "
            "and lyrics (must include [Intro], [Verse], [Chorus], and [Outro] section headers)."
        ),
        f"Title: {brief.title}\nBPM: {brief.bpm}\nArc: {brief.musical_arc}\nAvoid: {user_memory.disliked_elements}",
    )
    if llm_music:
        if isinstance(llm_music.get("style_tags"), str) and llm_music["style_tags"].strip():
            candidate_tags = _strip_disliked_phrases(llm_music["style_tags"], user_memory.disliked_elements)[:120].strip(" ,")
            if candidate_tags:
                style_tags = candidate_tags
        if isinstance(llm_music.get("lyrics"), str):
            candidate_lyrics = _strip_disliked_phrases(llm_music["lyrics"], user_memory.disliked_elements)
            if all(tag in candidate_lyrics for tag in ("[Intro]", "[Verse]", "[Chorus]", "[Outro]")):
                safe_lyrics = candidate_lyrics
    music_output = MusicOutput.model_validate(
        {
            "style_tags": style_tags,
            "lyrics": safe_lyrics,
            "bpm": brief.bpm,
            "duration_sec": brief.total_duration_sec,
            "disliked_elements": user_memory.disliked_elements,
        },
        context={"disliked_elements": user_memory.disliked_elements},
    )
    return {"music_output": music_output}


def visual_director_node(state: AgentGraphState) -> dict[str, Any]:
    """Node 3: Generate timestamped ScenePrompts with strict character seed continuity."""
    brief = state["production_brief"]
    assert brief is not None, "production_brief must be populated before visual_director."

    user_memory = state.get("user_memory") or UserMemoryProfile()
    prompt = state["prompt"]

    char_key, char_seed = _derive_character_key_and_seed(prompt, user_memory)
    safe_motif = _strip_disliked_phrases(prompt, user_memory.disliked_elements) or "futuristic horizon"
    palette_str = ", ".join(brief.colour_palette[:3]) or "balanced cinematic tones"
    framing = (
        "widescreen 16:9 cinema framing"
        if brief.aspect_ratio == "16:9"
        else "vertical 9:16 portrait framing"
    )
    styles = _extract_styles_from_prompt(prompt, user_memory)
    style_desc = f"{', '.join(styles[:2])}, {framing}, ultra-detailed 24fps film grain"
    style_desc = _strip_disliked_phrases(style_desc, user_memory.disliked_elements) or framing

    scenes: list[ScenePrompt] = []
    for idx, section in enumerate(brief.sections):
        camera = _CAMERA_MOVEMENTS[idx % len(_CAMERA_MOVEMENTS)]
        scene = ScenePrompt(
            scene_index=idx,
            start_sec=section.start_sec,
            end_sec=section.end_sec,
            subject_and_action=(
                f"Recurring {char_key} ({char_seed}) moving purposefully during {section.section_name.lower()} "
                f"amidst {safe_motif}"
            ),
            environment_and_lighting=(
                f"{section.mood.capitalize()} setting bathed in {palette_str} lighting"
            ),
            camera_movement=camera,
            style=style_desc,
            character_seed=char_seed,
        )
        scenes.append(scene)

    visual_output = VisualDirectorOutput(
        scenes=scenes,
        aspect_ratio=brief.aspect_ratio,
        character_seeds_used={char_key: char_seed},
        visual_theme=brief.visual_theme,
    )
    return {"visual_output": visual_output}


def memory_updater_node(
    state: AgentGraphState,
    memory_store: Optional[MemoryStore] = None,
) -> dict[str, Any]:
    """Node 4: Persist character seeds and project memory logs after generation."""
    store = _get_store(memory_store)
    user_id = state["user_id"]
    job_id = state.get("job_id")
    prompt = state["prompt"]
    brief = state.get("production_brief")
    visual_output = state.get("visual_output")

    user_memory = (state.get("user_memory") or store.get_user_memory(user_id)).model_copy(deep=True)
    if visual_output and visual_output.character_seeds_used:
        updated_seeds = dict(user_memory.character_seeds)
        updated_seeds.update(visual_output.character_seeds_used)
        user_memory.character_seeds = updated_seeds
        user_memory = store.upsert_user_memory(user_id, user_memory)

    summary = (
        f"Title: {brief.title}; BPM: {brief.bpm}; Aspect: {brief.aspect_ratio}; "
        f"Theme: {brief.visual_theme}"
        if brief
        else f"Generated project for prompt: {prompt}"
    )
    log_entry = store.log_project_memory(
        user_id=user_id,
        job_id=job_id,
        prompt=prompt,
        summary=summary,
        feedback=state.get("feedback_text"),
    )

    result = MemoryUpdateResult(
        user_id=user_id,
        job_id=job_id,
        action=state.get("feedback_action"),
        memory_updated=True,
        updated_preferences=user_memory,
        log_id=log_entry.id,
        summary=summary,
        should_regenerate=(state.get("feedback_action") == "regenerate"),
    )
    return {
        "user_memory": user_memory,
        "memory_update_result": result,
    }


class _FallbackCompiledGraph:
    """Sequential runner used when ``langgraph`` is not installed in the environment."""

    def __init__(self, nodes: list[tuple[str, Callable[[AgentGraphState], dict[str, Any]]]]) -> None:
        self._nodes = nodes

    def invoke(self, initial_state: AgentGraphState) -> dict[str, Any]:
        state: dict[str, Any] = dict(initial_state)
        for _name, fn in self._nodes:
            update = fn(state)  # type: ignore[arg-type]
            if update:
                state.update(update)
        return state


def build_generation_graph(memory_store: Optional[MemoryStore] = None) -> Any:
    """Construct and compile the 4-node LangGraph ``StateGraph``."""
    store = _get_store(memory_store)

    def _creative_director(state: AgentGraphState) -> dict[str, Any]:
        return creative_director_node(state, memory_store=store)

    def _memory_updater(state: AgentGraphState) -> dict[str, Any]:
        return memory_updater_node(state, memory_store=store)

    if _LANGGRAPH_AVAILABLE and StateGraph is not None:
        builder = StateGraph(AgentGraphState)
        builder.add_node("creative_director", _creative_director)
        builder.add_node("music_producer", music_producer_node)
        builder.add_node("visual_director", visual_director_node)
        builder.add_node("memory_updater", _memory_updater)

        builder.add_edge(START, "creative_director")
        builder.add_edge("creative_director", "music_producer")
        builder.add_edge("music_producer", "visual_director")
        builder.add_edge("visual_director", "memory_updater")
        builder.add_edge("memory_updater", END)
        return builder.compile()

    return _FallbackCompiledGraph(
        [
            ("creative_director", _creative_director),
            ("music_producer", music_producer_node),
            ("visual_director", visual_director_node),
            ("memory_updater", _memory_updater),
        ]
    )


def run_generation_pipeline(
    user_id: str,
    prompt: str,
    aspect_ratio: Literal["16:9", "9:16"] = "16:9",
    memory_store: Optional[MemoryStore] = None,
    *,
    job_id: Optional[str] = None,
) -> dict[str, Any]:
    """Execute the full creative director -> music -> visual -> memory graph."""
    store = _get_store(memory_store)
    compiled = build_generation_graph(memory_store=store)
    initial_state: AgentGraphState = {
        "user_id": user_id,
        "job_id": job_id or str(uuid.uuid4()),
        "prompt": prompt,
        "aspect_ratio": aspect_ratio,
    }
    return compiled.invoke(initial_state)


def _apply_feedback_to_profile(
    profile: UserMemoryProfile,
    action: Literal["approve", "regenerate"],
    feedback_text: Optional[str],
) -> UserMemoryProfile:
    """Update a user's long-term preferences from approval or regeneration feedback."""
    updated = profile.model_copy(deep=True)
    text = (feedback_text or "").strip()
    if not text:
        return updated

    lowered = text.lower()

    # Split feedback into short clauses so conjunctions do not swallow adjacent cues.
    clauses = [
        clause.strip()
        for clause in re.split(r"[.;,\n]+|\b(?:and|but|instead)\b", lowered)
        if clause.strip()
    ]

    # Extract explicit negative preferences (e.g. "avoid strobe", "no saxophone").
    dislike_pattern = re.compile(
        r"\b(?:no|avoid|remove|without|dislike|hate|stop using|drop)\s+([a-z0-9][a-z0-9\s-]{1,30})"
    )
    like_pattern = re.compile(
        r"\b(?:like|love|prefer|more|add|keep)\s+([a-z0-9][a-z0-9\s-]{1,30})"
    )

    for clause in clauses:
        for match in dislike_pattern.finditer(clause):
            phrase = match.group(1).strip(" .,!;:")
            if phrase and phrase not in [d.lower() for d in updated.disliked_elements]:
                updated.disliked_elements = [*updated.disliked_elements, phrase]
            updated.liked_styles = [
                style for style in updated.liked_styles if style.lower() != phrase
            ]

        for match in like_pattern.finditer(clause):
            phrase = match.group(1).strip(" .,!;:")
            if phrase and phrase not in [d.lower() for d in updated.disliked_elements]:
                if phrase not in [s.lower() for s in updated.liked_styles]:
                    updated.liked_styles = [*updated.liked_styles, phrase]

    # Recognise known genres/styles on approval or positive feedback.
    if action == "approve" or "more " in lowered:
        for kw in _KNOWN_STYLE_KEYWORDS:
            if kw in lowered and kw not in [s.lower() for s in updated.liked_styles]:
                if kw not in [d.lower() for d in updated.disliked_elements]:
                    updated.liked_styles = [*updated.liked_styles, kw]

    # Recognise colour palette preferences.
    for colour in _KNOWN_COLOUR_KEYWORDS:
        if colour in lowered:
            is_negative = bool(
                re.search(rf"(?:no|avoid|remove|without)\s+{re.escape(colour)}", lowered)
            )
            if not is_negative and colour not in [
                c.lower() for c in updated.preferred_colour_palette
            ]:
                updated.preferred_colour_palette = [*updated.preferred_colour_palette, colour]

    # Adjust BPM preferences on tempo feedback.
    min_bpm, max_bpm = updated.preferred_bpm_range
    explicit_bpm = re.search(r"\b(\d{2,3})\s*bpm\b", lowered)
    if explicit_bpm:
        target = max(40, min(240, int(explicit_bpm.group(1))))
        updated.preferred_bpm_range = (max(40, target - 12), min(240, target + 12))
    elif any(k in lowered for k in ("faster", "too slow", "higher bpm", "upbeat")):
        updated.preferred_bpm_range = (min(220, min_bpm + 10), min(240, max_bpm + 10))
    elif any(k in lowered for k in ("slower", "too fast", "lower bpm", "calmer")):
        updated.preferred_bpm_range = (max(40, min_bpm - 10), max(60, max_bpm - 10))

    return UserMemoryProfile.model_validate(updated.model_dump())


def run_feedback_memory_update(
    user_id: str,
    job_id: str,
    action: Literal["approve", "regenerate"],
    feedback_text: Optional[str] = None,
    scene_index: Optional[int] = None,
    memory_store: Optional[MemoryStore] = None,
) -> MemoryUpdateResult:
    """Process user feedback (approve/regenerate), update preferences, and log memory."""
    store = _get_store(memory_store)
    current_profile = store.get_user_memory(user_id)
    updated_profile = _apply_feedback_to_profile(current_profile, action, feedback_text)
    saved_profile = store.upsert_user_memory(user_id, updated_profile)

    scene_note = f" (scene {scene_index})" if scene_index is not None else ""
    summary = f"Feedback action '{action}' recorded for job {job_id}{scene_note}."
    if feedback_text:
        summary = f"{summary} Note: {feedback_text.strip()}"

    log_entry = store.log_project_memory(
        user_id=user_id,
        job_id=job_id,
        prompt=feedback_text or f"{action} job {job_id}",
        summary=summary,
        feedback=feedback_text or action,
        metadata={"action": action, "scene_index": scene_index},
    )

    return MemoryUpdateResult(
        user_id=user_id,
        job_id=job_id,
        action=action,
        memory_updated=True,
        updated_preferences=saved_profile,
        log_id=log_entry.id,
        summary=summary,
        should_regenerate=(action == "regenerate"),
    )
