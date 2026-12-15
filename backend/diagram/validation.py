"""Diagram validation and correction for canonical JSON.

Produces three separate severities — errors, warnings and suggestions — plus
the corrections that can actually be applied. Corrections come in two kinds:

* **safe** fixes repair broken structure without changing what the diagram
  means (a missing id, a duplicated id, an invalid position, an unknown shape
  type mapped into the diagram family);
* **meaning-changing** fixes alter the diagram's content (removing a connector
  whose endpoint no longer exists), so the API only applies them when the user
  has confirmed them.

Nothing here invents relationships, attributes or cardinalities: a relationship
is only reported, never created.
"""

import copy
import math
import re

from .schema import (
    FAMILY_DEFAULTS,
    FAMILY_NODE_TYPES,
    NODE_TYPES,
    enforce_family,
)

# Shapes a family may hold; ``group`` is a canvas construct on top of that.
GENERAL_SHAPES = {
    "text", "rectangle", "roundedRectangle", "ellipse", "diamond", "triangle",
    "hexagon", "parallelogram", "invertedTriangle", "trapezoid", "pentagon",
    "octagon", "cylinder", "cloud", "star", "callout", "stickyNote",
    "multipleDocument", "group",
}

ENTITY_TYPES = {"entity", "weakEntity"}
ATTRIBUTE_TYPES = {"attribute", "multivaluedAttribute", "derivedAttribute"}
RELATIONSHIP_TYPES = {"relationship"}

DEFAULT_POSITION = {"x": 120, "y": 120}
DEFAULT_SIZE = {"width": 160, "height": 72}
GENERIC_LABEL_RE = re.compile(r"^(?:node|shape|item)\s*\d*$", re.I)


def _issue(code, message, **extra):
    return {"code": code, "message": message, **extra}


def _number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _numeric_position(value):
    return (
        isinstance(value, dict)
        and _number(value.get("x"))
        and _number(value.get("y"))
    )


def _numeric_size(value):
    return (
        isinstance(value, dict)
        and _number(value.get("width"))
        and _number(value.get("height"))
        and value["width"] > 0
        and value["height"] > 0
    )


def _overlaps(a, b, gap=0):
    return not (
        a["x"] + a["width"] + gap <= b["x"]
        or b["x"] + b["width"] + gap <= a["x"]
        or a["y"] + a["height"] + gap <= b["y"]
        or b["y"] + b["height"] + gap <= a["y"]
    )


def _box(node):
    position = node.get("position") or {}
    size = node.get("size") or {}
    return {
        "x": float(position.get("x") or 0),
        "y": float(position.get("y") or 0),
        "width": float(size.get("width") or 0),
        "height": float(size.get("height") or 0),
    }


def validate_diagram_report(data):
    """Return ``{ok, errors, warnings, suggestions, fixes}`` for a diagram."""
    errors, warnings, suggestions, fixes = [], [], [], []

    if not isinstance(data, dict):
        errors.append(_issue("invalid_diagram", "The diagram is not an object."))
        return _report(errors, warnings, suggestions, fixes)
    if not isinstance(data.get("nodes"), list):
        errors.append(_issue("invalid_nodes", "The diagram's nodes must be an array."))
    if not isinstance(data.get("edges"), list):
        errors.append(_issue("invalid_edges", "The diagram's edges must be an array."))
    if errors:
        return _report(errors, warnings, suggestions, fixes)

    diagram_type = str(data.get("diagram_type") or "").lower()
    family = FAMILY_NODE_TYPES.get(diagram_type)
    nodes = data.get("nodes") or []
    edges = data.get("edges") or []

    ids = set()
    node_map = {}
    duplicate_nodes = []
    missing_position = []
    invalid_positions = []
    invalid_sizes = []
    invalid_types = []
    for index, node in enumerate(nodes):
        if not isinstance(node, dict):
            errors.append(
                _issue("invalid_node", f"Node {index + 1} is not an object.", nodeIndex=index)
            )
            continue
        node_id = node.get("id")
        if not isinstance(node_id, str) or not node_id.strip():
            errors.append(
                _issue("missing_node_id", f"Node {index + 1} has no id.", nodeIndex=index)
            )
        elif node_id in ids:
            errors.append(
                _issue("duplicate_node_id", f"Node id “{node_id}” is used more than once.", nodeId=node_id)
            )
            duplicate_nodes.append(node_id)
        else:
            ids.add(node_id)
            node_map[node_id] = node

        if "position" not in node or node.get("position") is None:
            errors.append(
                _issue("missing_position", f"Node “{node.get('id') or index + 1}” has no position.", nodeId=node_id, nodeIndex=index)
            )
            missing_position.append(node_id or index)
        elif not _numeric_position(node.get("position")):
            errors.append(
                _issue("invalid_position", f"Node “{node.get('id') or index + 1}” has an invalid position.", nodeId=node_id, nodeIndex=index)
            )
            invalid_positions.append(node_id or index)

        if "size" in node and not _numeric_size(node.get("size")):
            errors.append(
                _issue("invalid_size", f"Node “{node.get('id') or index + 1}” has an invalid size.", nodeId=node_id, nodeIndex=index)
            )
            invalid_sizes.append(node_id or index)

        node_type = node.get("type")
        if not isinstance(node_type, str) or node_type not in NODE_TYPES:
            errors.append(
                _issue(
                    "invalid_node_type",
                    f"Node “{node.get('id') or index + 1}” has an unknown shape type “{node_type}”.",
                    nodeId=node_id,
                    nodeIndex=index,
                )
            )
            invalid_types.append(node_id or index)
        elif family and node_type not in family and node_type not in GENERAL_SHAPES:
            warnings.append(
                _issue(
                    "type_outside_family",
                    f"“{node_id}” is a {node_type} shape, which is not part of a {diagram_type} diagram.",
                    nodeId=node_id,
                )
            )

        label = node.get("label")
        if not isinstance(label, str) or not label.strip():
            suggestions.append(
                _issue("empty_label", f"Node “{node_id or index + 1}” has no label.", nodeId=node_id)
            )
        elif GENERIC_LABEL_RE.match(label.strip()):
            suggestions.append(
                _issue("generic_label", f"“{label}” is a placeholder name; a real label will read better.", nodeId=node_id)
            )
        elif len(label.strip()) > 60:
            suggestions.append(
                _issue("long_label", f"“{label[:40]}…” is long; consider a shorter name.", nodeId=node_id)
            )

    edge_ids = set()
    dangling = []
    for index, edge in enumerate(edges):
        if not isinstance(edge, dict):
            errors.append(
                _issue("invalid_edge", f"Edge {index + 1} is not an object.", edgeIndex=index)
            )
            continue
        edge_id = edge.get("id")
        if not isinstance(edge_id, str) or not edge_id.strip():
            errors.append(
                _issue("missing_edge_id", f"Edge {index + 1} has no id.", edgeIndex=index)
            )
        elif edge_id in edge_ids:
            errors.append(
                _issue("duplicate_edge_id", f"Edge id “{edge_id}” is used more than once.", edgeId=edge_id)
            )
        else:
            edge_ids.add(edge_id)

        source, target = edge.get("source"), edge.get("target")
        if not source or not target:
            errors.append(
                _issue("missing_edge_endpoint", f"Edge “{edge_id or index + 1}” is missing an endpoint.", edgeId=edge_id, edgeIndex=index)
            )
            dangling.append(edge_id or index)
        elif source not in node_map or target not in node_map:
            errors.append(
                _issue(
                    "edge_missing_nodes",
                    f"Edge “{edge_id or index + 1}” connects nodes that do not exist.",
                    edgeId=edge_id,
                    edgeIndex=index,
                )
            )
            dangling.append(edge_id or index)
        elif source == target:
            warnings.append(
                _issue("self_loop", f"Edge “{edge_id or index + 1}” connects a node to itself.", edgeId=edge_id)
            )

    # --- DFD semantics -----------------------------------------------------
    # DFD text generation uses canonical edges for flows. Keep incomplete
    # processes editable (warnings), but report notation-invalid connections.
    if diagram_type == "dfd":
        dfd_participants = {"externalEntity", "dfdProcess", "dataStore"}
        dfd_degree = {node_id: {"in": 0, "out": 0} for node_id in node_map}
        seen_flows = set()
        for edge in edges:
            if not isinstance(edge, dict):
                continue
            source, target = edge.get("source"), edge.get("target")
            source_node, target_node = node_map.get(source), node_map.get(target)
            if not source_node or not target_node:
                continue
            source_type, target_type = source_node.get("type"), target_node.get("type")
            if source_type not in dfd_participants or target_type not in dfd_participants:
                errors.append(_issue(
                    "dfd_invalid_flow_endpoint",
                    f"DFD flow â€œ{edge.get('id') or 'unnamed'}â€ must connect an external entity, process, or data store.",
                    edgeId=edge.get("id"),
                ))
            if {source_type, target_type} == {"externalEntity", "dataStore"} or source_type == target_type == "dataStore":
                errors.append(_issue(
                    "dfd_forbidden_connection",
                    f"DFD flow â€œ{edge.get('id') or 'unnamed'}â€ connects components that cannot exchange data directly.",
                    edgeId=edge.get("id"),
                ))
            if not str(edge.get("label") or "").strip():
                warnings.append(_issue(
                    "dfd_unlabeled_flow",
                    f"DFD flow â€œ{edge.get('id') or 'unnamed'}â€ has no meaningful data label.",
                    edgeId=edge.get("id"),
                ))
            if source == target:
                warnings.append(_issue(
                    "dfd_self_loop",
                    f"DFD flow â€œ{edge.get('id') or 'unnamed'}â€ is a self-loop and should be reviewed.",
                    edgeId=edge.get("id"),
                ))
            flow_key = (source, target, str(edge.get("label") or "").strip().lower())
            if flow_key in seen_flows:
                warnings.append(_issue(
                    "dfd_duplicate_flow",
                    f"DFD flow â€œ{edge.get('id') or 'unnamed'}â€ duplicates an identical flow.",
                    edgeId=edge.get("id"),
                ))
            seen_flows.add(flow_key)
            if source in dfd_degree:
                dfd_degree[source]["out"] += 1
            if target in dfd_degree:
                dfd_degree[target]["in"] += 1

        for node_id, node in node_map.items():
            if node.get("type") not in dfd_participants:
                continue
            degree_info = dfd_degree[node_id]
            if degree_info["in"] == 0 and degree_info["out"] == 0:
                warnings.append(_issue(
                    "dfd_isolated_component",
                    f"DFD component â€œ{node.get('label') or node_id}â€ is isolated and has no data flows.",
                    nodeId=node_id,
                ))
            if node.get("type") == "dfdProcess":
                if degree_info["in"] == 0:
                    warnings.append(_issue(
                        "dfd_process_no_input",
                        f"Process â€œ{node.get('label') or node_id}â€ has no incoming data flow.",
                        nodeId=node_id,
                    ))
                if degree_info["out"] == 0:
                    warnings.append(_issue(
                        "dfd_process_no_output",
                        f"Process â€œ{node.get('label') or node_id}â€ has no outgoing data flow.",
                        nodeId=node_id,
                    ))

    # --- structure warnings -------------------------------------------------
    degree = {node_id: 0 for node_id in node_map}
    neighbours = {node_id: set() for node_id in node_map}
    for edge in edges:
        if not isinstance(edge, dict):
            continue
        source, target = edge.get("source"), edge.get("target")
        if source in node_map and target in node_map:
            degree[source] += 1
            degree[target] += 1
            neighbours[source].add(target)
            neighbours[target].add(source)

    if not nodes:
        warnings.append(_issue("empty_diagram", "The diagram has no shapes."))
    elif not edges:
        suggestions.append(
            _issue("no_connections", "No shapes are connected; connect the shapes that belong together.")
        )

    for node_id, node in node_map.items():
        node_type = node.get("type")
        if node_type in ENTITY_TYPES and degree[node_id] == 0:
            warnings.append(
                _issue(
                    "isolated_entity",
                    f"Entity “{node.get('label') or node_id}” is not connected to anything.",
                    nodeId=node_id,
                )
            )
            suggestions.append(
                _issue(
                    "connect_entity",
                    f"Connect “{node.get('label') or node_id}” to a relationship.",
                    nodeId=node_id,
                )
            )

        if node_type in RELATIONSHIP_TYPES:
            entity_neighbours = [
                other
                for other in neighbours[node_id]
                if (node_map.get(other) or {}).get("type") in ENTITY_TYPES
            ]
            if len(entity_neighbours) < 2:
                warnings.append(
                    _issue(
                        "relationship_under_connected",
                        f"Relationship “{node.get('label') or node_id}” joins "
                        f"{len(entity_neighbours)} entit{'y' if len(entity_neighbours) == 1 else 'ies'}; "
                        "an ER relationship needs two.",
                        nodeId=node_id,
                    )
                )
                suggestions.append(
                    _issue(
                        "complete_relationship",
                        f"Connect “{node.get('label') or node_id}” to the second entity it relates.",
                        nodeId=node_id,
                    )
                )

        if diagram_type == "er" and node_type in ENTITY_TYPES:
            has_attribute_node = any(
                (node_map.get(other) or {}).get("type") in ATTRIBUTE_TYPES
                for other in neighbours[node_id]
            )
            listed = node.get("attributes") or []
            if not has_attribute_node and not listed:
                warnings.append(
                    _issue(
                        "missing_attributes",
                        f"Entity “{node.get('label') or node_id}” has no attributes.",
                        nodeId=node_id,
                    )
                )

    # Duplicate relationship nodes: same label between the same two entities.
    relationship_nodes = [
        (node_id, node) for node_id, node in node_map.items()
        if node.get("type") in RELATIONSHIP_TYPES
    ]
    seen_relationships = {}
    for node_id, node in relationship_nodes:
        neighbours_key = tuple(sorted(neighbours[node_id]))
        key = (
            str(node.get("label") or "").strip().lower(),
            neighbours_key,
        )
        if key in seen_relationships:
            other = seen_relationships[key]
            warnings.append(
                _issue(
                    "duplicate_relationship",
                    f"“{node.get('label') or node_id}” duplicates the relationship “{other}”.",
                    nodeId=node_id,
                )
            )
        else:
            seen_relationships[key] = node.get("label") or node_id

    seen_edges = {}
    for edge in edges:
        if not isinstance(edge, dict):
            continue
        source, target = edge.get("source"), edge.get("target")
        if source not in node_map or target not in node_map:
            continue
        pair = tuple(sorted((source, target)))
        key = (pair, str(edge.get("label") or "").strip().lower())
        if key in seen_edges:
            warnings.append(
                _issue(
                    "duplicate_edge",
                    f"“{edge.get('id')}” repeats the same connection as “{seen_edges[key]}”.",
                    edgeId=edge.get("id"),
                )
            )
        else:
            seen_edges[key] = edge.get("id")

    if diagram_type == "er" and len(node_map) > 1 and not relationship_nodes:
        suggestions.append(
            _issue(
                "no_relationships",
                "The ER diagram has entities but no relationship diamonds; add at least one.",
            )
        )

    # Layout suggestion: overlapping shapes are readable but untidy.
    boxes = [
        (node_id, _box(node))
        for node_id, node in node_map.items()
        if _numeric_position(node.get("position")) and _numeric_size(node.get("size"))
    ]
    overlap_pairs = 0
    for i in range(len(boxes)):
        for j in range(i + 1, len(boxes)):
            if _overlaps(boxes[i][1], boxes[j][1]):
                overlap_pairs += 1
    if overlap_pairs:
        suggestions.append(
            _issue(
                "overlapping_nodes",
                f"{overlap_pairs} pair{'s' if overlap_pairs != 1 else ''} of shapes overlap; "
                "spreading them out will make the diagram easier to read.",
                count=overlap_pairs,
            )
        )

    # --- corrections --------------------------------------------------------
    if missing_position or invalid_positions:
        fixes.append(
            {
                "id": "place_missing_positions",
                "code": "position",
                "description": "Give every shape a valid position (it is placed on a grid first).",
                "safe": True,
                "count": len(missing_position) + len(invalid_positions),
            }
        )
    if invalid_sizes:
        fixes.append(
            {
                "id": "reset_invalid_sizes",
                "code": "size",
                "description": f"Reset {len(invalid_sizes)} invalid shape size(s) to the default box.",
                "safe": True,
                "count": len(invalid_sizes),
            }
        )
    if nodes and any(
        not isinstance(node.get("id"), str) or not node.get("id", "").strip()
        for node in nodes
        if isinstance(node, dict)
    ):
        fixes.append(
            {
                "id": "assign_missing_node_ids",
                "code": "missing_node_id",
                "description": "Assign an id to every shape that is missing one.",
                "safe": True,
                "count": 1,
            }
        )
    if duplicate_nodes:
        fixes.append(
            {
                "id": "rename_duplicate_node_ids",
                "code": "duplicate_node_id",
                "description": (
                    "Give duplicated shape ids a unique suffix (existing connectors keep "
                    "pointing at the first shape with that id)."
                ),
                "safe": True,
                "count": len(duplicate_nodes),
            }
        )
    if any(
        not isinstance(edge.get("id"), str) or not edge.get("id", "").strip()
        for edge in edges
        if isinstance(edge, dict)
    ):
        fixes.append(
            {
                "id": "assign_missing_edge_ids",
                "code": "missing_edge_id",
                "description": "Assign an id to every connector that is missing one.",
                "safe": True,
                "count": 1,
            }
        )
    # Count rather than list: the same id may repeat more than twice.
    repeated = len(edges) - len(edge_ids) - sum(
        1 for edge in edges
        if isinstance(edge, dict) and not (isinstance(edge.get("id"), str) and edge.get("id").strip())
    )
    if repeated > 0:
        fixes.append(
            {
                "id": "rename_duplicate_edge_ids",
                "code": "duplicate_edge_id",
                "description": "Give duplicated connector ids a unique suffix.",
                "safe": True,
                "count": repeated,
            }
        )
    if invalid_types:
        fixes.append(
            {
                "id": "coerce_invalid_types",
                "code": "invalid_node_type",
                "description": (
                    "Map unknown shape types into the diagram's own notation "
                    f"({FAMILY_DEFAULTS.get(diagram_type, 'its default shape')})."
                ),
                "safe": True,
                "count": len(invalid_types),
            }
        )
    if dangling:
        fixes.append(
            {
                "id": "remove_dangling_edges",
                "code": "edge_missing_nodes",
                "description": (
                    "Remove connectors whose endpoints do not exist. This changes the "
                    "diagram's content, so it only runs when you confirm it."
                ),
                "safe": False,
                "count": len(dangling),
            }
        )

    return _report(errors, warnings, suggestions, fixes)


def _report(errors, warnings, suggestions, fixes):
    return {
        "ok": not errors,
        "errors": errors,
        "warnings": warnings,
        "suggestions": suggestions,
        "fixes": fixes,
        "summary": {
            "errors": len(errors),
            "warnings": len(warnings),
            "suggestions": len(suggestions),
            "safe_fixes": sum(1 for fix in fixes if fix["safe"]),
            "confirm_fixes": sum(1 for fix in fixes if not fix["safe"]),
        },
    }


def _fresh_id(base, used):
    candidate = base
    suffix = 2
    while candidate in used:
        candidate = f"{base}_{suffix}"
        suffix += 1
    used.add(candidate)
    return candidate


def apply_fixes(data, mode="safe"):
    """Apply safe fixes, plus confirmed ones when ``mode == "confirmed"``.

    Returns ``(corrected_diagram, applied_fix_ids)``. The input is never mutated,
    so the caller can still offer the untouched diagram.
    """
    if mode not in {"safe", "confirmed"}:
        raise ValueError("mode must be 'safe' or 'confirmed'")
    diagram = copy.deepcopy(data)
    nodes = diagram.get("nodes")
    edges = diagram.get("edges")
    applied = []
    if not isinstance(nodes, list) or not isinstance(edges, list):
        return diagram, applied

    used_node_ids = set()
    duplicate_renames = {}
    assigned_nodes = False
    for index, node in enumerate(nodes):
        if not isinstance(node, dict):
            continue
        node_id = node.get("id")
        if not isinstance(node_id, str) or not node_id.strip():
            node["id"] = _fresh_id(f"node_{index + 1}", used_node_ids)
            assigned_nodes = True
            node_id = node["id"]
        elif node_id in used_node_ids:
            # Keep the connector meaning honest: the first shape keeps the id.
            new_id = _fresh_id(node_id, used_node_ids)
            duplicate_renames[(index, node_id)] = new_id
            node["id"] = new_id
            node_id = new_id
        used_node_ids.add(node_id)

    if assigned_nodes:
        applied.append("assign_missing_node_ids")
    if duplicate_renames:
        # Edges that pointed at the duplicated id keep pointing at the first
        # shape; only the renamed duplicate's own self-reference is rewritten.
        for index, _old in duplicate_renames:
            node = nodes[index]
            for edge in edges:
                if not isinstance(edge, dict):
                    continue
                if edge.get("source") == edge.get("target") == _old:
                    edge["source"] = node["id"]
                    edge["target"] = node["id"]
        applied.append("rename_duplicate_node_ids")

    placed = 0
    sized = 0
    for index, node in enumerate(nodes):
        if not isinstance(node, dict):
            continue
        if not _numeric_position(node.get("position")):
            node["position"] = {
                "x": DEFAULT_POSITION["x"] + (index % 4) * 160,
                "y": DEFAULT_POSITION["y"] + (index // 4) * 120,
            }
            placed += 1
        if node.get("size") is not None:
            if not _numeric_size(node.get("size")):
                node["size"] = dict(DEFAULT_SIZE)
                sized += 1
        elif not node.get("size"):
            node["size"] = dict(DEFAULT_SIZE)
            sized += 1
    if placed:
        applied.append("place_missing_positions")
    if sized:
        applied.append("reset_invalid_sizes")

    coerced = 0
    diagram_type = str(diagram.get("diagram_type") or "").lower()
    for node in nodes:
        if not isinstance(node, dict):
            continue
        if not isinstance(node.get("type"), str) or node["type"] not in NODE_TYPES:
            node["type"] = enforce_family(
                node.get("type") or FAMILY_DEFAULTS.get(diagram_type, "process"),
                diagram_type,
            )
            coerced += 1
    if coerced:
        applied.append("coerce_invalid_types")

    used_edge_ids = set()
    assigned_edges = False
    renamed_edges = 0
    for index, edge in enumerate(edges):
        if not isinstance(edge, dict):
            continue
        edge_id = edge.get("id")
        if not isinstance(edge_id, str) or not edge_id.strip():
            edge["id"] = _fresh_id(f"edge_{index + 1}", used_edge_ids)
            assigned_edges = True
        elif edge_id in used_edge_ids:
            edge["id"] = _fresh_id(edge_id, used_edge_ids)
            renamed_edges += 1
        else:
            used_edge_ids.add(edge_id)
    if assigned_edges:
        applied.append("assign_missing_edge_ids")
    if renamed_edges:
        applied.append("rename_duplicate_edge_ids")

    if mode == "confirmed":
        node_ids = {
            node.get("id") for node in nodes if isinstance(node, dict) and node.get("id")
        }
        kept = [
            edge
            for edge in edges
            if isinstance(edge, dict)
            and edge.get("source") in node_ids
            and edge.get("target") in node_ids
        ]
        if len(kept) != len(edges):
            diagram["edges"] = kept
            applied.append("remove_dangling_edges")

    return diagram, applied
