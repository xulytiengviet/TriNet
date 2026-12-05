import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from evaluate_asr import distance, evaluate, normalize
from offline_speech import recognize_whisper


class SpeechTests(unittest.TestCase):
    def test_score_counts_keep_vietnamese_tones(self):
        self.assertEqual(normalize("  VA\u0306N,  hóa!  "), "văn hóa")
        result = evaluate([("má bà", "ma bà"), ("đỏ", "đỏ")])
        self.assertEqual((result["word_edits"], result["reference_words"]), (1, 3))
        self.assertEqual((result["char_edits"], result["reference_chars"]), (1, 6))

    def test_score_penalizes_insertions_and_deletions(self):
        self.assertEqual(distance([], ["extra"]), 1)
        self.assertEqual(distance(["a", "b"], []), 2)
        with self.assertRaises(ValueError):
            evaluate([])

    def test_whisper_preserves_word_boundaries_timestamps_and_confidence(self):
        word = SimpleNamespace(word=" Việt", start=0.2, end=0.6, probability=0.75)
        segments = [SimpleNamespace(text="tiếng", words=[]), SimpleNamespace(text=" Việt", words=[word])]
        model = Mock()
        model.transcribe.return_value = (iter(segments), None)
        result = recognize_whisper(model, "audio")
        self.assertEqual(result["text"], "tiếng Việt")
        self.assertEqual(result["words"], [dict(word="Việt", start=0.2, end=0.6, conf=0.75)])
        self.assertIs(model.transcribe.call_args.kwargs["vad_filter"], True)

    def test_no_detected_speech_returns_empty_transcript(self):
        model = Mock()
        model.transcribe.return_value = (iter([]), None)
        self.assertEqual(recognize_whisper(model, "silence"), {"text": "", "words": []})


if __name__ == "__main__":
    unittest.main()
