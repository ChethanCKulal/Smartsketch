"""SVG export rendering tests."""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from export.svg_export import diagram_to_svg


DIAGRAM = {
    "diagram_type": "er",
    "nodes": [
        {
            "id": "n1",
            "type": "entity",
            "label": "Student",
            "attributes": ["StudentID", "Name"],
            "position": {"x": 0, "y": 0},
            "size": {"width": 120, "height": 60},
            "style": {},
        },
        {
            "id": "n2",
            "type": "ellipse",
            "label": "Course",
            "position": {"x": 300, "y": 100},
            "size": {"width": 100, "height": 50},
            "style": {},
        },
    ],
    "edges": [
        {"id": "e1", "source": "n1", "target": "n2", "label": "Enrolls", "arrow": "forward", "style": {}},
        {"id": "e2", "source": "n1", "target": "n2", "label": "", "arrow": "both", "style": {}},
        {"id": "e3", "source": "n1", "target": "n2", "label": "", "arrow": "none", "lineStyle": "dashed", "style": {}},
    ],
}


def test_svg_contains_nodes_and_labels():
    svg = diagram_to_svg(DIAGRAM)
    assert svg.startswith("<svg")
    assert "Student" in svg and "Course" in svg
    # ER entities show only the name; attributes are separate oval nodes.
    assert "Student" in svg
    assert "Enrolls" in svg


def test_svg_arrows_and_dasharray():
    svg = diagram_to_svg(DIAGRAM)
    assert svg.count('marker-end="url(#arrow)"') == 2  # forward + both
    assert svg.count('marker-start="url(#arrow-start)"') == 1  # both
    assert 'stroke-dasharray="8 6"' in svg


def test_svg_escapes_user_text():
    hostile = {
        "nodes": [
            {
                "id": "n1",
                "type": "text",
                "label": '<script>alert("x")</script>',
                "position": {"x": 0, "y": 0},
                "size": {"width": 80, "height": 40},
                "style": {},
            }
        ],
        "edges": [],
    }
    svg = diagram_to_svg(hostile)
    assert "<script>" not in svg
    assert "&lt;script&gt;" in svg


def test_empty_diagram_renders_blank_canvas():
    svg = diagram_to_svg({"nodes": [], "edges": []})
    assert svg.startswith("<svg") and svg.endswith("</svg>")


def test_dark_theme_export_uses_charcoal_canvas_and_white_ink():
    svg = diagram_to_svg(DIAGRAM, theme="dark")
    assert "#141414" in svg  # obsidian canvas
    assert "#181818" in svg  # graphite node fill
    assert "#ffffff" in svg  # crisp white outline / label
    assert "#e5e7eb" in svg  # light connector stroke
    assert "#4767e8" not in svg  # no light-theme accent leaks through


def test_transparent_export_has_no_canvas_fill():
    svg = diagram_to_svg(DIAGRAM, theme="dark", transparent=True)
    assert "#141414" not in svg
    assert svg.startswith("<svg")


def _single(node_type, label="Thing", **extra):
    return {
        "nodes": [
            {
                "id": "n1",
                "type": node_type,
                "label": label,
                "position": {"x": 0, "y": 0},
                "size": {"width": 120, "height": 90},
                "style": {},
                **extra,
            }
        ],
        "edges": [],
    }


def test_notation_shapes_are_drawn_not_boxed():
    # A DFD process is a circle, not a rounded box.
    assert "<ellipse" in diagram_to_svg(_single("dfdProcess", "Order"))
    # The abstract class carries its stereotype and its three compartments.
    abstract = diagram_to_svg(_single("abstractClass", "Base"))
    assert "\u00ABabstract\u00BB Base" in abstract
    assert abstract.count("<line") >= 2
    # An actor is a stick figure, never a plain rectangle.
    actor = diagram_to_svg(_single("actor", "Teacher"))
    assert "<circle" in actor and actor.count("<line") == 4
    assert "Teacher" in actor
    # A data flow is a directional arrow.
    assert "<polygon" in diagram_to_svg(_single("dataFlow", "Payment"))
