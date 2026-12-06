"""Tests for checking AI responses and standard theme names."""

import json

import pytest

from app.ai import AIResponseError, _parse_classifications, canonicalize_theme


@pytest.mark.parametrize(
    ("input_theme", "expected"),
    [
        ("Late Delivery", "Delivery Delay"),
        ("delayed delivery", "Delivery Delay"),
        ("wrong order", "Order Accuracy"),
        ("pricing and payments", "Pricing & Payments"),
        ("  FOOD QUALITY  ", "Food Quality"),
    ],
)
def test_theme_aliases_normalize_to_canonical_values(input_theme, expected):
    """Different wording for a theme should produce the same standard name."""
    assert canonicalize_theme(input_theme) == expected


def test_unknown_theme_is_rejected():
    """Unknown theme names should be rejected."""
    with pytest.raises(ValueError, match="Unrecognized theme"):
        canonicalize_theme("Mystery")


def test_classification_parser_requires_exact_ids_and_valid_fields():
    """The response must include each requested comment with valid labels."""
    raw = json.dumps(
        {
            "classifications": [
                {"feedback_id": "FB1", "sentiment": "NEGATIVE", "theme": "Late Delivery"}
            ]
        }
    )
    assert _parse_classifications(raw, {"FB1"}) == [
        {"feedback_id": "FB1", "sentiment": "negative", "theme": "Delivery Delay"}
    ]

    with pytest.raises(AIResponseError, match="every requested"):
        _parse_classifications(raw, {"FB1", "FB2"})
