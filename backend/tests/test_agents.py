"""Unit tests for the multi-agent creative pipeline, schemas, and memory store.

All tests execute deterministically offline using the in-memory fallback store.
Docstrings and comments follow British English (en-GB).
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

from pydantic import ValidationError

# Ensure ``backend/`` is importable regardless of the caller's working directory.
_BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from app.agents.graph import (  # noqa: E402
    build_generation_graph,
    run_feedback_memory_update,
    run_generation_pipeline,
)
from app.agents.memory_store import (  # noqa: E402
    EMBEDDING_DIM,
    MemoryStore,
    cosine_similarity,
    embed_text,
)
from app.agents.schemas import (  # noqa: E402
    MemoryUpdateResult,
    MusicOutput,
    ProductionBrief,
    ProjectMemoryMatch,
    ScenePrompt,
    TimestampedSection,
    UserMemoryProfile,
    VisualDirectorOutput,
)

VALID_LYRICS = "\n".join(
    [
        "[Intro]",
        "Soft synth pulse under distant rain.",
        "[Verse]",
        "Footsteps echo down the neon arcade.",
        "[Chorus]",
        "We race the horizon till dawn arrives.",
        "[Outro]",
        "Fading analogue chords into silence.",
    ]
)


class SchemaValidationTests(unittest.TestCase):
    """Validate Pydantic v2 constraints across agent output models."""

    def test_music_output_style_tags_strict_120_char_limit(self) -> None:
        exact_120 = "a" * 120
        model = MusicOutput(style_tags=exact_120, lyrics=VALID_LYRICS)
        self.assertEqual(len(model.style_tags), 120)

        over_120 = "a" * 121
        with self.assertRaises(ValidationError):
            MusicOutput(style_tags=over_120, lyrics=VALID_LYRICS)

        with self.assertRaises(ValidationError):
            MusicOutput(style_tags="   ", lyrics=VALID_LYRICS)

    def test_music_output_lyrics_require_all_structural_markers(self) -> None:
        for missing_tag in ("[Intro]", "[Verse]", "[Chorus]", "[Outro]"):
            incomplete = "\n".join(
                line for line in VALID_LYRICS.splitlines() if missing_tag not in line
            )
            with self.assertRaises(ValidationError, msg=f"Should reject missing {missing_tag}"):
                MusicOutput(style_tags="synthwave, 118 bpm", lyrics=incomplete)

    def test_music_output_rejects_disliked_elements_via_field_and_context(self) -> None:
        with self.assertRaises(ValidationError):
            MusicOutput(
                style_tags="synthwave, saxophone, 115 bpm",
                lyrics=VALID_LYRICS,
                disliked_elements=["saxophone"],
            )

        with self.assertRaises(ValidationError):
            MusicOutput.model_validate(
                {
                    "style_tags": "synthwave, 115 bpm",
                    "lyrics": VALID_LYRICS + "\nStrobe flashes overhead.",
                },
                context={"disliked_elements": ["strobe"]},
            )

    def test_scene_prompt_formatted_prompt_and_timestamp_range(self) -> None:
        scene = ScenePrompt(
            scene_index=0,
            start_sec=0.0,
            end_sec=8.0,
            subject_and_action="Cyberpunk courier sprinting across wet rooftops",
            environment_and_lighting="Neon cyan mist and rain-slicked reflections",
            camera_movement="Fast tracking shot on wide lens",
            style="16:9 anamorphic cinematic film grain",
            character_seed="seed-courier-01",
        )
        self.assertEqual(scene.timestamp_range, "00:00 - 00:08")
        self.assertEqual(
            scene.formatted_prompt,
            (
                "Cyberpunk courier sprinting across wet rooftops + "
                "Neon cyan mist and rain-slicked reflections + "
                "Fast tracking shot on wide lens + "
                "16:9 anamorphic cinematic film grain"
            ),
        )

    def test_user_memory_profile_bpm_bounds_and_normalisation(self) -> None:
        profile = UserMemoryProfile(
            liked_styles=[" synthwave ", "Synthwave", "cinematic"],
            disliked_elements=["strobe", "  brass  "],
            preferred_bpm_range=(100, 128),
            preferred_colour_palette=["warm amber", "teal"],
            character_seeds={"courier": "seed-99aabbcc"},
        )
        self.assertEqual(profile.liked_styles, ["synthwave", "cinematic"])
        self.assertEqual(profile.disliked_elements, ["strobe", "brass"])
        self.assertEqual(profile.preferred_colour_palette, ["warm amber", "teal"])

        with self.assertRaises(ValidationError):
            UserMemoryProfile(preferred_bpm_range=(140, 110))

        with self.assertRaises(ValidationError):
            UserMemoryProfile(preferred_bpm_range=(20, 120))

    def test_visual_director_output_rejects_overlapping_scenes(self) -> None:
        scene_1 = ScenePrompt(
            scene_index=0,
            start_sec=0.0,
            end_sec=10.0,
            subject_and_action="Subject enters",
            environment_and_lighting="Soft dusk",
            camera_movement="Slow push-in",
            style="16:9 cinematic",
            character_seed="seed-abc123",
        )
        scene_2 = ScenePrompt(
            scene_index=1,
            start_sec=8.0,
            end_sec=16.0,
            subject_and_action="Subject turns",
            environment_and_lighting="Neon alley",
            camera_movement="Orbital sweep",
            style="16:9 cinematic",
            character_seed="seed-abc123",
        )
        with self.assertRaises(ValidationError):
            VisualDirectorOutput(scenes=[scene_1, scene_2], aspect_ratio="16:9")


class MemoryStoreTests(unittest.TestCase):
    """Verify deterministic offline read/write and cosine similarity search."""

    def test_embeddings_are_deterministic_and_1536_dim(self) -> None:
        v1 = embed_text("neon cyberpunk synthwave rain")
        v2 = embed_text("neon cyberpunk synthwave rain")
        self.assertEqual(len(v1), EMBEDDING_DIM)
        self.assertEqual(v1, v2)
        self.assertAlmostEqual(cosine_similarity(v1, v2), 1.0, places=5)

    def test_memory_read_write_and_user_isolation(self) -> None:
        store = MemoryStore(database_url="")
        profile = UserMemoryProfile(
            liked_styles=["dream pop", "synthwave"],
            disliked_elements=["heavy metal", "strobe"],
            preferred_bpm_range=(95, 115),
            preferred_colour_palette=["deep indigo", "warm amber"],
            character_seeds={"traveller": "seed-trv001"},
        )
        store.upsert_user_memory("user-1", profile)

        fetched = store.get_user_memory("user-1")
        self.assertEqual(fetched.liked_styles, ["dream pop", "synthwave"])
        self.assertEqual(fetched.preferred_bpm_range, (95, 115))
        self.assertEqual(fetched.character_seeds, {"traveller": "seed-trv001"})

        other = store.get_user_memory("user-2")
        self.assertEqual(other.liked_styles, [])

    def test_similarity_search_ranks_related_projects_highest(self) -> None:
        store = MemoryStore(database_url="")
        store.log_project_memory(
            user_id="user-1",
            job_id="job-folk",
            prompt="Quiet acoustic guitar ballad in an autumn woodland cabin",
            summary="Acoustic folk, 78 BPM, warm timber lighting",
        )
        store.log_project_memory(
            user_id="user-1",
            job_id="job-cyber",
            prompt="Neon cyberpunk synthwave courier chasing holograms in rainy Tokyo",
            summary="Synthwave, 124 BPM, neon cyan and magenta",
        )
        store.log_project_memory(
            user_id="user-2",
            job_id="job-other-user",
            prompt="Neon cyberpunk synthwave courier in rainy Tokyo",
            summary="Should not leak to user-1",
        )

        matches = store.search_similar_projects(
            user_id="user-1",
            query_text="Rainy neon cyberpunk synthwave rooftop chase",
            limit=2,
        )
        self.assertEqual(len(matches), 2)
        self.assertIsInstance(matches[0], ProjectMemoryMatch)
        self.assertEqual(matches[0].job_id, "job-cyber")
        self.assertGreater(matches[0].similarity, matches[1].similarity)
        self.assertTrue(all(m.user_id == "user-1" for m in matches))


class LangGraphPipelineTests(unittest.TestCase):
    """End-to-end tests for the 4-node graph and feedback memory updates."""

    def test_generation_pipeline_respects_memory_and_character_seed_continuity(self) -> None:
        store = MemoryStore(database_url="")
        seed_profile = UserMemoryProfile(
            liked_styles=["synthwave", "cinematic"],
            disliked_elements=["saxophone", "strobe"],
            preferred_bpm_range=(108, 124),
            preferred_colour_palette=["neon cyan", "warm amber"],
            character_seeds={"courier": "seed-courier-77"},
        )
        store.upsert_user_memory("user-alpha", seed_profile)

        result = run_generation_pipeline(
            user_id="user-alpha",
            prompt="A lone courier gliding through rainy cyberpunk streets with saxophone and strobe",
            aspect_ratio="9:16",
            memory_store=store,
            job_id="job-001",
        )

        brief: ProductionBrief = result["production_brief"]
        music: MusicOutput = result["music_output"]
        visual: VisualDirectorOutput = result["visual_output"]
        mem_result: MemoryUpdateResult = result["memory_update_result"]

        self.assertEqual(brief.aspect_ratio, "9:16")
        self.assertGreaterEqual(len(brief.sections), 4)
        self.assertLessEqual(len(music.style_tags), 120)
        self.assertNotIn("saxophone", music.style_tags.lower())
        self.assertNotIn("saxophone", music.lyrics.lower())
        self.assertNotIn("strobe", music.lyrics.lower())

        # Every scene must carry the persisted character seed for visual continuity.
        self.assertEqual(len(visual.scenes), len(brief.sections))
        for scene in visual.scenes:
            self.assertEqual(scene.character_seed, "seed-courier-77")
            self.assertIn(" + ", scene.formatted_prompt)

        self.assertTrue(mem_result.memory_updated)
        self.assertEqual(len(store.get_recent_logs("user-alpha")), 1)

    def test_new_character_seed_persists_across_runs(self) -> None:
        store = MemoryStore(database_url="")
        first = run_generation_pipeline(
            user_id="user-beta",
            prompt="Astronaut drifting above a frozen moon",
            aspect_ratio="16:9",
            memory_store=store,
        )
        first_seed = first["visual_output"].scenes[0].character_seed
        self.assertIsNotNone(first_seed)

        second = run_generation_pipeline(
            user_id="user-beta",
            prompt="Astronaut entering an orbital observatory",
            aspect_ratio="16:9",
            memory_store=store,
        )
        for scene in second["visual_output"].scenes:
            self.assertEqual(scene.character_seed, first_seed)

    def test_feedback_memory_update_learns_preferences_and_dislikes(self) -> None:
        store = MemoryStore(database_url="")
        store.upsert_user_memory(
            "user-gamma",
            UserMemoryProfile(
                liked_styles=["electronic"],
                preferred_bpm_range=(110, 125),
            ),
        )

        regen_res = run_feedback_memory_update(
            user_id="user-gamma",
            job_id="job-99",
            action="regenerate",
            feedback_text="Avoid strobe and no glitch; prefer warm amber and slower tempo",
            scene_index=1,
            memory_store=store,
        )
        self.assertTrue(regen_res.memory_updated)
        self.assertTrue(regen_res.should_regenerate)
        self.assertIn("strobe", regen_res.updated_preferences.disliked_elements)
        self.assertIn("glitch", regen_res.updated_preferences.disliked_elements)
        self.assertIn("warm amber", regen_res.updated_preferences.preferred_colour_palette)
        self.assertEqual(regen_res.updated_preferences.preferred_bpm_range, (100, 115))

        approve_res = run_feedback_memory_update(
            user_id="user-gamma",
            job_id="job-100",
            action="approve",
            feedback_text="Love the synthwave atmosphere",
            memory_store=store,
        )
        self.assertFalse(approve_res.should_regenerate)
        self.assertIn("synthwave", approve_res.updated_preferences.liked_styles)
        self.assertEqual(len(store.get_recent_logs("user-gamma")), 2)

    def test_build_generation_graph_compiles(self) -> None:
        store = MemoryStore(database_url="")
        graph = build_generation_graph(memory_store=store)
        output = graph.invoke(
            {
                "user_id": "user-graph",
                "job_id": "job-graph",
                "prompt": "Minimalist orchestral dawn over misty mountains",
                "aspect_ratio": "16:9",
            }
        )
        self.assertIn("production_brief", output)
        self.assertIn("music_output", output)
        self.assertIn("visual_output", output)
        self.assertIn("memory_update_result", output)


if __name__ == "__main__":
    unittest.main()
