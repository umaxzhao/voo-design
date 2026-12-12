const tools = [
  {
    "name": "build_layout",
    "description": "Create a complete tree of up to 200 editable layers in one undoable batch. Supported types: frame, rect, ellipse, text, line, path (path requires SVG d data) and icon (Lucide icon name). For one poster, screen or composed page, make one top-level frame and put its artwork, vector paths, icons and text in that frame's children so the result moves as one composition; use type=text for editable copy. CONTAINERS ARE FRAMES, NEVER ROUNDED RECTS: build every card, panel, button, nav row, badge, list row and section band as type=frame (fill, cornerRadius and stroke live on the frame) and nest its text, icons and controls as children — never layer text or icons on top of a sibling rect. Nest sections inside the screen frame too, so the tree mirrors the real DOM and each component moves, clips and resizes as one unit. Prefer frame autoLayout (direction, gap, padding, alignItems) with child layoutWidth/layoutHeight fill or hug for those containers. Text defaults to auto sizing from its content; set textSizing:'fixed' only when a text layer should wrap to its width. Text lineHeight supports font-size multiplier (e.g. 1.5) or pixel values (e.g. 24). Use separate top-level nodes only when they should be independent. All x/y coordinates are absolute canvas coordinates, including children (parentId establishes ownership, not a coordinate offset). Frame autoLayout supports direction, wrapping, item/cross gaps, per-side padding, alignment, distribution, fixed/hug sizing and min/max. Child layoutWidth/layoutHeight accept fixed, hug or fill; layoutPosition accepts flow or absolute. A frame, rect, ellipse, text or icon may carry shadow:{enabled,color,blur,offsetX,offsetY,opacity}; opacity is 0–100. It is stored on the layer effect stack and renders as a drop shadow. Text is measured after its typography is applied. Lines run from (x,y) to (x+width,y+height). After creating a composition, call capture_canvas and inspect_layout before finishing. Returns {created:[{id,name,type}],count}. You may batch multiple tool calls in one step.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "parentId": {
          "type": "string"
        },
        "nodes": {
          "type": "array",
          "minItems": 1,
          "maxItems": 200,
          "items": {
            "$ref": "#/$defs/node"
          }
        }
      },
      "required": [
        "nodes"
      ],
      "additionalProperties": false,
      "$defs": {
        "node": {
          "type": "object",
          "properties": {
            "type": {
              "type": "string",
              "enum": [
                "frame",
                "rect",
                "ellipse",
                "text",
                "line",
                "path",
                "icon"
              ]
            },
            "icon": {
              "type": "string",
              "description": "Canonical Lucide icon name, e.g. user-plus, user, settings, search, bell, heart, check, x, plus, home"
            },
            "layout": {
              "type": "string",
              "enum": [
                "none",
                "horizontal",
                "vertical"
              ]
            },
            "name": {
              "type": "string"
            },
            "fill": {
              "type": "string"
            },
            "stroke": {
              "type": "string"
            },
            "strokeAlign": {
              "type": "string"
            },
            "text": {
              "type": "string"
            },
            "fontFamily": {
              "type": "string"
            },
            "color": {
              "type": "string"
            },
            "d": {
              "type": "string"
            },
            "id": {
              "type": "string"
            },
            "backgroundColor": {
              "type": "string"
            },
            "x": {
              "type": "number"
            },
            "y": {
              "type": "number"
            },
            "width": {
              "type": "number"
            },
            "height": {
              "type": "number"
            },
            "strokeWidth": {
              "type": "number"
            },
            "cornerRadius": {
              "type": "number"
            },
            "opacity": {
              "type": "number"
            },
            "fontSize": {
              "type": "number"
            },
            "lineHeight": {
              "type": "number"
            },
            "letterSpacing": {
              "type": "number"
            },
            "textSizing": {
              "type": "string",
              "enum": [
                "auto",
                "fixed"
              ]
            },
            "fontWeight": {
              "anyOf": [
                {
                  "type": "string"
                },
                {
                  "type": "number"
                }
              ]
            },
            "align": {
              "type": "string",
              "enum": [
                "left",
                "center",
                "right"
              ]
            },
            "layoutPosition": {
              "type": "string",
              "enum": [
                "flow",
                "absolute"
              ]
            },
            "layoutWidth": {
              "type": "string",
              "enum": [
                "fixed",
                "hug",
                "fill"
              ]
            },
            "layoutHeight": {
              "type": "string",
              "enum": [
                "fixed",
                "hug",
                "fill"
              ]
            },
            "shadow": {
              "type": "object",
              "properties": {
                "enabled": {
                  "type": "boolean"
                },
                "color": {
                  "type": "string"
                },
                "blur": {
                  "type": "number"
                },
                "offsetX": {
                  "type": "number"
                },
                "offsetY": {
                  "type": "number"
                },
                "opacity": {
                  "type": "number"
                }
              },
              "additionalProperties": false
            },
            "propertyRefs": {
              "type": "object",
              "description": "Binds this layer to a component property. text names a text property, visible a boolean, instance an instance swap.",
              "properties": {
                "text": {
                  "type": "string"
                },
                "visible": {
                  "type": "string"
                },
                "instance": {
                  "type": "string"
                }
              },
              "additionalProperties": false
            },
            "autoLayout": {
              "type": "object",
              "properties": {
                "layout": {
                  "type": "string",
                  "enum": [
                    "none",
                    "horizontal",
                    "vertical"
                  ]
                },
                "direction": {
                  "type": "string",
                  "enum": [
                    "horizontal",
                    "vertical"
                  ]
                },
                "gap": {
                  "type": "number"
                },
                "crossGap": {
                  "type": "number"
                },
                "padding": {
                  "anyOf": [
                    {
                      "type": "number"
                    },
                    {
                      "type": "object",
                      "properties": {
                        "top": {
                          "type": "number"
                        },
                        "right": {
                          "type": "number"
                        },
                        "bottom": {
                          "type": "number"
                        },
                        "left": {
                          "type": "number"
                        }
                      },
                      "additionalProperties": false
                    }
                  ]
                },
                "wrap": {
                  "type": "boolean"
                },
                "alignItems": {
                  "type": "string",
                  "enum": [
                    "start",
                    "center",
                    "end",
                    "stretch"
                  ]
                },
                "justifyContent": {
                  "type": "string",
                  "enum": [
                    "start",
                    "center",
                    "end",
                    "space-between",
                    "space-around",
                    "space-evenly"
                  ]
                },
                "alignContent": {
                  "type": "string",
                  "enum": [
                    "start",
                    "center",
                    "end",
                    "space-between",
                    "space-around",
                    "space-evenly"
                  ]
                },
                "widthMode": {
                  "type": "string",
                  "enum": [
                    "fixed",
                    "hug"
                  ]
                },
                "heightMode": {
                  "type": "string",
                  "enum": [
                    "fixed",
                    "hug"
                  ]
                },
                "minWidth": {
                  "type": "number",
                  "minimum": 0
                },
                "maxWidth": {
                  "type": "number",
                  "minimum": 0
                },
                "minHeight": {
                  "type": "number",
                  "minimum": 0
                },
                "maxHeight": {
                  "type": "number",
                  "minimum": 0
                }
              },
              "additionalProperties": false
            },
            "children": {
              "type": "array",
              "items": {
                "$ref": "#/$defs/node"
              }
            }
          },
          "required": [
            "type",
            "name",
            "x",
            "y",
            "width",
            "height"
          ],
          "additionalProperties": false
        }
      }
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "stream_layout",
    "description": "Stream an incremental HTML/layout snippet onto the active canvas with live progressive rendering and animated agent cursor. Pass final: true when the generation is complete to commit it as editable canvas layers.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "html": {
          "type": "string",
          "description": "The full HTML string or accumulated snippet so far."
        },
        "chunk": {
          "type": "string",
          "description": "Optional delta text/chunk to append to the active stream buffer."
        },
        "final": {
          "type": "boolean",
          "description": "Whether this chunk completes the generation and should commit native layers."
        },
        "clear": {
          "type": "boolean",
          "description": "Clear the active streaming preview without committing any layers."
        },
        "frameId": {
          "type": "string",
          "description": "Optional target page or frame node ID to place elements into."
        }
      }
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "describe_selection",
    "description": "Report which layer is currently selected on the canvas.",
    "inputSchema": {
      "type": "object",
      "properties": {}
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false
    }
  },
  {
    "name": "inspect_layer_tree",
    "description": "Inspect the canvas hierarchy and metadata of a specific layer or the whole canvas document. Each returned node has id, kind, parentId, geometry, style, and nested children up to depth. Call this before editing so you know the existing layers.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerId": {
          "type": "string",
          "description": "Optional target layer ID. If omitted, inspects root or selection."
        },
        "depth": {
          "type": "number",
          "description": "Optional max traversal depth below the target (default 4)."
        }
      }
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false
    }
  },
  {
    "name": "mutate_layer_layout",
    "description": "Update position, size, rotation, and Auto Layout child sizing/position mode (fixed, hug, fill; flow or absolute). Moving a frame moves its descendants together.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerId": {
          "type": "string"
        },
        "patch": {
          "type": "object",
          "properties": {
            "x": {
              "type": "number"
            },
            "y": {
              "type": "number"
            },
            "width": {
              "type": "number"
            },
            "height": {
              "type": "number"
            },
            "rotation": {
              "type": "number"
            },
            "layoutWidth": {
              "type": "string",
              "enum": [
                "fixed",
                "hug",
                "fill"
              ]
            },
            "layoutHeight": {
              "type": "string",
              "enum": [
                "fixed",
                "hug",
                "fill"
              ]
            },
            "layoutPosition": {
              "type": "string",
              "enum": [
                "flow",
                "absolute"
              ]
            }
          }
        }
      },
      "required": [
        "layerId",
        "patch"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "mutate_layer_style",
    "description": "Update paints/gradient geometry, stroke details, opacity, blend mode, layer/background blur and the layer effect stack.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerId": {
          "type": "string"
        },
        "patch": {
          "type": "object",
          "properties": {
            "fill": {
              "type": "string",
              "description": "Solid color or the editor's CSS gradient string. Prefer gradient for structured stop/geometry edits."
            },
            "stroke": {
              "type": "string",
              "pattern": "^(#[0-9a-fA-F]{3,8}|transparent|rgba?\\([^)]*\\)|hsla?\\([^)]*\\))$",
              "description": "Editor color: hex, rgb(), rgba(), hsl(), hsla(), or transparent."
            },
            "fills": {
              "type": "array",
              "items": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "object"
                  }
                ]
              }
            },
            "strokes": {
              "type": "array",
              "items": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "object"
                  }
                ]
              }
            },
            "fillOpacity": {
              "type": "number",
              "minimum": 0,
              "maximum": 1
            },
            "strokeOpacity": {
              "type": "number",
              "minimum": 0,
              "maximum": 1
            },
            "opacity": {
              "type": "number",
              "minimum": 0,
              "maximum": 1
            },
            "fillHidden": {
              "type": "boolean"
            },
            "strokeHidden": {
              "type": "boolean"
            },
            "strokeWidth": {
              "type": "number",
              "minimum": 0,
              "maximum": 100000
            },
            "cornerRadius": {
              "type": "number",
              "minimum": 0,
              "maximum": 100000
            },
            "strokeCap": {
              "type": "string",
              "enum": [
                "butt",
                "round",
                "square"
              ]
            },
            "strokeJoin": {
              "type": "string",
              "enum": [
                "miter",
                "round",
                "bevel"
              ]
            },
            "strokeAlign": {
              "type": "string",
              "enum": [
                "center",
                "inside",
                "outside"
              ]
            },
            "strokeDash": {
              "anyOf": [
                {
                  "type": "string",
                  "enum": [
                    "solid",
                    "dashed",
                    "dotted"
                  ]
                },
                {
                  "type": "array",
                  "minItems": 1,
                  "items": {
                    "type": "number",
                    "minimum": 0,
                    "maximum": 100000
                  }
                }
              ]
            },
            "strokeMiterLimit": {
              "type": "number",
              "minimum": 1,
              "maximum": 100000
            },
            "blendMode": {
              "type": "string",
              "enum": [
                "source-over",
                "multiply",
                "screen",
                "overlay",
                "darken",
                "lighten",
                "color-dodge",
                "color-burn",
                "hard-light",
                "soft-light",
                "difference",
                "exclusion",
                "hue",
                "saturation",
                "color",
                "luminosity",
                "dissolve",
                "linear-burn",
                "linear-dodge",
                "vivid-light",
                "linear-light",
                "pin-light",
                "hard-mix",
                "subtract",
                "divide"
              ]
            },
            "layerBlur": {
              "type": "number",
              "minimum": 0,
              "maximum": 100
            },
            "backgroundBlur": {
              "type": "number",
              "minimum": 0,
              "maximum": 100
            },
            "gradient": {
              "type": "object",
              "properties": {
                "type": {
                  "type": "string",
                  "enum": [
                    "linear",
                    "radial",
                    "angular",
                    "diamond",
                    "mesh"
                  ]
                },
                "angle": {
                  "type": "number",
                  "minimum": -3600,
                  "maximum": 3600
                },
                "stops": {
                  "type": "array",
                  "minItems": 2,
                  "items": {
                    "type": "object",
                    "properties": {
                      "color": {
                        "type": "string",
                        "pattern": "^#[0-9a-fA-F]{6}$"
                      },
                      "position": {
                        "type": "number",
                        "minimum": 0,
                        "maximum": 100
                      },
                      "opacity": {
                        "type": "number",
                        "minimum": 0,
                        "maximum": 100
                      }
                    },
                    "required": [
                      "color",
                      "position"
                    ],
                    "additionalProperties": false
                  }
                },
                "geometry": {
                  "type": "object",
                  "properties": {
                    "centerX": {
                      "type": "number",
                      "minimum": -200,
                      "maximum": 300
                    },
                    "centerY": {
                      "type": "number",
                      "minimum": -200,
                      "maximum": 300
                    },
                    "width": {
                      "type": "number",
                      "minimum": 0,
                      "maximum": 400
                    },
                    "height": {
                      "type": "number",
                      "minimum": 0,
                      "maximum": 400
                    },
                    "startX": {
                      "type": "number",
                      "minimum": -200,
                      "maximum": 300
                    },
                    "startY": {
                      "type": "number",
                      "minimum": -200,
                      "maximum": 300
                    },
                    "endX": {
                      "type": "number",
                      "minimum": -200,
                      "maximum": 300
                    },
                    "endY": {
                      "type": "number",
                      "minimum": -200,
                      "maximum": 300
                    },
                    "points": {
                      "type": "array",
                      "items": {
                        "type": "object",
                        "properties": {
                          "x": {
                            "type": "number",
                            "minimum": -200,
                            "maximum": 300
                          },
                          "y": {
                            "type": "number",
                            "minimum": -200,
                            "maximum": 300
                          },
                          "color": {
                            "type": "string"
                          },
                          "opacity": {
                            "type": "number",
                            "minimum": 0,
                            "maximum": 100
                          }
                        },
                        "required": [
                          "x",
                          "y",
                          "color"
                        ],
                        "additionalProperties": false
                      }
                    },
                    "blur": {
                      "type": "number",
                      "minimum": 0,
                      "maximum": 500
                    }
                  },
                  "required": [],
                  "additionalProperties": false
                }
              },
              "required": [
                "type"
              ],
              "additionalProperties": false
            },
            "effects": {
              "anyOf": [
                {
                  "type": "object",
                  "properties": {
                    "shadow": {
                      "type": "object",
                      "properties": {
                        "enabled": {
                          "type": "boolean"
                        },
                        "color": {
                          "type": "string",
                          "pattern": "^(#[0-9a-fA-F]{3,8}|transparent|rgba?\\([^)]*\\)|hsla?\\([^)]*\\))$",
                          "description": "Editor color: hex, rgb(), rgba(), hsl(), hsla(), or transparent."
                        },
                        "blur": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        },
                        "offsetX": {
                          "type": "number",
                          "minimum": -200,
                          "maximum": 200
                        },
                        "offsetY": {
                          "type": "number",
                          "minimum": -200,
                          "maximum": 200
                        },
                        "spread": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        },
                        "opacity": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        }
                      },
                      "required": [],
                      "additionalProperties": false
                    },
                    "innerShadow": {
                      "type": "object",
                      "properties": {
                        "enabled": {
                          "type": "boolean"
                        },
                        "color": {
                          "type": "string",
                          "pattern": "^(#[0-9a-fA-F]{3,8}|transparent|rgba?\\([^)]*\\)|hsla?\\([^)]*\\))$",
                          "description": "Editor color: hex, rgb(), rgba(), hsl(), hsla(), or transparent."
                        },
                        "blur": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        },
                        "offsetX": {
                          "type": "number",
                          "minimum": -200,
                          "maximum": 200
                        },
                        "offsetY": {
                          "type": "number",
                          "minimum": -200,
                          "maximum": 200
                        },
                        "spread": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        },
                        "opacity": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        }
                      },
                      "required": [],
                      "additionalProperties": false
                    },
                    "glow": {
                      "type": "object",
                      "properties": {
                        "enabled": {
                          "type": "boolean"
                        },
                        "color": {
                          "type": "string",
                          "pattern": "^(#[0-9a-fA-F]{3,8}|transparent|rgba?\\([^)]*\\)|hsla?\\([^)]*\\))$",
                          "description": "Editor color: hex, rgb(), rgba(), hsl(), hsla(), or transparent."
                        },
                        "blur": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        },
                        "spread": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        },
                        "opacity": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        }
                      },
                      "required": [],
                      "additionalProperties": false
                    },
                    "innerGlow": {
                      "type": "object",
                      "properties": {
                        "enabled": {
                          "type": "boolean"
                        },
                        "color": {
                          "type": "string",
                          "pattern": "^(#[0-9a-fA-F]{3,8}|transparent|rgba?\\([^)]*\\)|hsla?\\([^)]*\\))$",
                          "description": "Editor color: hex, rgb(), rgba(), hsl(), hsla(), or transparent."
                        },
                        "blur": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        },
                        "size": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        },
                        "opacity": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        }
                      },
                      "required": [],
                      "additionalProperties": false
                    },
                    "bevel": {
                      "type": "object",
                      "properties": {
                        "enabled": {
                          "type": "boolean"
                        },
                        "depth": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        },
                        "size": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 200
                        },
                        "angle": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 360
                        },
                        "softness": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        }
                      },
                      "required": [],
                      "additionalProperties": false
                    },
                    "satin": {
                      "type": "object",
                      "properties": {
                        "enabled": {
                          "type": "boolean"
                        },
                        "color": {
                          "type": "string",
                          "pattern": "^(#[0-9a-fA-F]{3,8}|transparent|rgba?\\([^)]*\\)|hsla?\\([^)]*\\))$",
                          "description": "Editor color: hex, rgb(), rgba(), hsl(), hsla(), or transparent."
                        },
                        "opacity": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        },
                        "angle": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 360
                        },
                        "distance": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        },
                        "blur": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        },
                        "invert": {
                          "type": "boolean"
                        }
                      },
                      "required": [],
                      "additionalProperties": false
                    },
                    "glass": {
                      "type": "object",
                      "properties": {
                        "enabled": {
                          "type": "boolean"
                        },
                        "blur": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        },
                        "tint": {
                          "type": "string",
                          "pattern": "^(#[0-9a-fA-F]{3,8}|transparent|rgba?\\([^)]*\\)|hsla?\\([^)]*\\))$",
                          "description": "Editor color: hex, rgb(), rgba(), hsl(), hsla(), or transparent."
                        },
                        "opacity": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        },
                        "highlight": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        },
                        "angle": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 360
                        }
                      },
                      "required": [],
                      "additionalProperties": false
                    },
                    "texture": {
                      "type": "object",
                      "properties": {
                        "enabled": {
                          "type": "boolean"
                        },
                        "color": {
                          "type": "string",
                          "pattern": "^(#[0-9a-fA-F]{3,8}|transparent|rgba?\\([^)]*\\)|hsla?\\([^)]*\\))$",
                          "description": "Editor color: hex, rgb(), rgba(), hsl(), hsla(), or transparent."
                        },
                        "secondaryColor": {
                          "anyOf": [
                            {
                              "type": "string",
                              "pattern": "^(#[0-9a-fA-F]{3,8}|transparent|rgba?\\([^)]*\\)|hsla?\\([^)]*\\))$",
                              "description": "Editor color: hex, rgb(), rgba(), hsl(), hsla(), or transparent."
                            },
                            {
                              "type": "null"
                            }
                          ]
                        },
                        "opacity": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 1
                        },
                        "density": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 1
                        },
                        "size": {
                          "type": "number",
                          "minimum": 1,
                          "maximum": 12
                        },
                        "seed": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 9999
                        },
                        "blendMode": {
                          "type": "string",
                          "enum": [
                            "source-over",
                            "multiply",
                            "screen",
                            "overlay",
                            "darken",
                            "lighten",
                            "color-dodge",
                            "color-burn",
                            "hard-light",
                            "soft-light",
                            "difference",
                            "exclusion",
                            "hue",
                            "saturation",
                            "color",
                            "luminosity",
                            "dissolve",
                            "linear-burn",
                            "linear-dodge",
                            "vivid-light",
                            "linear-light",
                            "pin-light",
                            "hard-mix",
                            "subtract",
                            "divide"
                          ]
                        }
                      },
                      "required": [],
                      "additionalProperties": false
                    },
                    "fill": {
                      "type": "object",
                      "properties": {
                        "enabled": {
                          "type": "boolean"
                        },
                        "color": {
                          "type": "string",
                          "pattern": "^(#[0-9a-fA-F]{3,8}|transparent|rgba?\\([^)]*\\)|hsla?\\([^)]*\\))$",
                          "description": "Editor color: hex, rgb(), rgba(), hsl(), hsla(), or transparent."
                        },
                        "opacity": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        }
                      },
                      "required": [],
                      "additionalProperties": false
                    },
                    "gradientOverlay": {
                      "type": "object",
                      "properties": {
                        "enabled": {
                          "type": "boolean"
                        },
                        "stops": {
                          "type": "array",
                          "minItems": 2,
                          "items": {
                            "type": "object",
                            "properties": {
                              "color": {
                                "type": "string",
                                "pattern": "^(#[0-9a-fA-F]{3,8}|transparent|rgba?\\([^)]*\\)|hsla?\\([^)]*\\))$",
                                "description": "Editor color: hex, rgb(), rgba(), hsl(), hsla(), or transparent."
                              },
                              "location": {
                                "type": "number",
                                "minimum": 0,
                                "maximum": 1
                              }
                            },
                            "required": [
                              "color",
                              "location"
                            ],
                            "additionalProperties": false
                          }
                        },
                        "angle": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 360
                        },
                        "opacity": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        }
                      },
                      "required": [],
                      "additionalProperties": false
                    },
                    "stroke": {
                      "type": "object",
                      "properties": {
                        "enabled": {
                          "type": "boolean"
                        },
                        "color": {
                          "type": "string",
                          "pattern": "^(#[0-9a-fA-F]{3,8}|transparent|rgba?\\([^)]*\\)|hsla?\\([^)]*\\))$",
                          "description": "Editor color: hex, rgb(), rgba(), hsl(), hsla(), or transparent."
                        },
                        "width": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        },
                        "opacity": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 100
                        },
                        "position": {
                          "type": "string",
                          "enum": [
                            "inside",
                            "center",
                            "outside"
                          ]
                        }
                      },
                      "required": [],
                      "additionalProperties": false
                    }
                  },
                  "required": [],
                  "additionalProperties": false
                },
                {
                  "type": "null"
                }
              ],
              "description": "Replace the layer effect stack; null clears it. Effect opacity is 0–100 except texture (0–1)."
            }
          },
          "additionalProperties": false,
          "minProperties": 1
        }
      },
      "required": [
        "layerId",
        "patch"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "mutate_layer_text",
    "description": "Update typography and text content on a text layer.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerId": {
          "type": "string"
        },
        "patch": {
          "type": "object",
          "properties": {
            "textContent": {
              "type": "string"
            },
            "text": {
              "type": "string"
            },
            "fontFamily": {
              "type": "string"
            },
            "fontSize": {
              "type": "number",
              "minimum": 1,
              "maximum": 100000
            },
            "fontWeight": {
              "anyOf": [
                {
                  "type": "string",
                  "enum": [
                    "100",
                    "200",
                    "300",
                    "400",
                    "normal",
                    "500",
                    "600",
                    "700",
                    "800",
                    "900",
                    "bold"
                  ]
                },
                {
                  "type": "number",
                  "enum": [
                    100,
                    200,
                    300,
                    400,
                    500,
                    600,
                    700,
                    800,
                    900
                  ]
                }
              ]
            },
            "italic": {
              "type": "boolean"
            },
            "underline": {
              "type": "boolean"
            },
            "lineHeight": {
              "type": "number",
              "minimum": 0.01,
              "maximum": 3,
              "description": "Font-size multiplier, not pixels."
            },
            "letterSpacing": {
              "type": "number",
              "minimum": -10,
              "maximum": 40,
              "description": "Additional spacing in document pixels."
            },
            "textAlign": {
              "type": "string",
              "enum": [
                "left",
                "center",
                "right",
                "justify"
              ]
            },
            "align": {
              "type": "string",
              "enum": [
                "left",
                "center",
                "right",
                "justify"
              ]
            },
            "color": {
              "type": "string",
              "pattern": "^(#[0-9a-fA-F]{3,8}|transparent|rgba?\\([^)]*\\)|hsla?\\([^)]*\\))$",
              "description": "Editor color: hex, rgb(), rgba(), hsl(), hsla(), or transparent."
            },
            "fill": {
              "type": "string",
              "pattern": "^(#[0-9a-fA-F]{3,8}|transparent|rgba?\\([^)]*\\)|hsla?\\([^)]*\\))$",
              "description": "Editor color: hex, rgb(), rgba(), hsl(), hsla(), or transparent."
            },
            "boxWidth": {
              "type": "number",
              "minimum": 0,
              "maximum": 8192
            }
          },
          "additionalProperties": false,
          "minProperties": 1
        }
      },
      "required": [
        "layerId",
        "patch"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "mutate_auto_layout",
    "description": "Configure or update Auto Layout on a frame/group: direction, wrapping, item and line gaps, per-side padding, item alignment, distribution, fixed/hug sizing and min/max constraints. Omitted fields preserve current settings; `enabled: false` disables it.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerId": {
          "type": "string"
        },
        "config": {
          "type": "object",
          "properties": {
            "enabled": {
              "type": "boolean"
            },
            "direction": {
              "type": "string",
              "enum": [
                "horizontal",
                "vertical"
              ]
            },
            "gap": {
              "type": "number"
            },
            "crossGap": {
              "type": "number"
            },
            "padding": {
              "anyOf": [
                {
                  "type": "number"
                },
                {
                  "type": "object",
                  "properties": {
                    "top": {
                      "type": "number"
                    },
                    "right": {
                      "type": "number"
                    },
                    "bottom": {
                      "type": "number"
                    },
                    "left": {
                      "type": "number"
                    }
                  },
                  "additionalProperties": false
                }
              ]
            },
            "wrap": {
              "type": "boolean"
            },
            "alignment": {
              "type": "string",
              "enum": [
                "start",
                "center",
                "end",
                "space-between",
                "stretch"
              ]
            },
            "alignItems": {
              "type": "string",
              "enum": [
                "start",
                "center",
                "end",
                "stretch"
              ]
            },
            "justifyContent": {
              "type": "string",
              "enum": [
                "start",
                "center",
                "end",
                "space-between",
                "space-around",
                "space-evenly"
              ]
            },
            "alignContent": {
              "type": "string",
              "enum": [
                "start",
                "center",
                "end",
                "space-between",
                "space-around",
                "space-evenly"
              ]
            },
            "widthMode": {
              "type": "string",
              "enum": [
                "fixed",
                "hug"
              ]
            },
            "heightMode": {
              "type": "string",
              "enum": [
                "fixed",
                "hug"
              ]
            },
            "minWidth": {
              "anyOf": [
                {
                  "type": "number",
                  "minimum": 0
                },
                {
                  "type": "null"
                }
              ]
            },
            "maxWidth": {
              "anyOf": [
                {
                  "type": "number",
                  "minimum": 0
                },
                {
                  "type": "null"
                }
              ]
            },
            "minHeight": {
              "anyOf": [
                {
                  "type": "number",
                  "minimum": 0
                },
                {
                  "type": "null"
                }
              ]
            },
            "maxHeight": {
              "anyOf": [
                {
                  "type": "number",
                  "minimum": 0
                },
                {
                  "type": "null"
                }
              ]
            }
          },
          "required": [
            "enabled"
          ]
        }
      },
      "required": [
        "layerId",
        "config"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "batch_mutate_layers",
    "description": "Execute multiple layer mutations in a single atomic undoable transaction.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "mutations": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "type": {
                "type": "string",
                "enum": [
                  "layout",
                  "style",
                  "text",
                  "autoLayout"
                ]
              },
              "layerId": {
                "type": "string"
              },
              "patch": {
                "type": "object"
              }
            },
            "required": [
              "type",
              "layerId",
              "patch"
            ]
          }
        }
      },
      "required": [
        "mutations"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "create_shape",
    "description": "Create a new rectangle, ellipse, or text layer on the canvas.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "kind": {
          "type": "string",
          "enum": [
            "rect",
            "ellipse",
            "text"
          ]
        },
        "x": {
          "type": "number"
        },
        "y": {
          "type": "number"
        },
        "width": {
          "type": "number"
        },
        "height": {
          "type": "number"
        },
        "text": {
          "type": "string",
          "description": "Text content for text layers."
        },
        "fill": {
          "type": "string"
        },
        "name": {
          "type": "string"
        }
      },
      "required": [
        "kind",
        "x",
        "y",
        "width",
        "height"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "delete_layers",
    "description": "Delete one or more layers from the canvas.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerIds": {
          "type": "array",
          "items": {
            "type": "string"
          }
        }
      },
      "required": [
        "layerIds"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "duplicate_layer",
    "description": "Duplicate a single layer and select the copy.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerId": {
          "type": "string"
        }
      },
      "required": [
        "layerId"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "fork_frame",
    "description": "Fork/duplicate an entire frame or artboard to an adjacent non-overlapping canvas position for side-by-side comparison, A/B testing, or iterative edits.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "frameId": {
          "type": "string",
          "description": "Source frame ID to duplicate."
        },
        "name": {
          "type": "string",
          "description": "Optional name for the forked variant."
        },
        "direction": {
          "type": "string",
          "enum": [
            "right",
            "bottom"
          ],
          "description": "Placement direction (default: 'right')."
        },
        "padding": {
          "type": "number",
          "description": "Spacing in pixels from adjacent frames (default: 80)."
        }
      },
      "required": [
        "frameId"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "select_layers",
    "description": "Replace the current selection with the given layers.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerIds": {
          "type": "array",
          "items": {
            "type": "string"
          }
        }
      },
      "required": [
        "layerIds"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "group_layers",
    "description": "Group two or more layers into a folder or, when section is true, an organizational canvas Section.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerIds": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "name": {
          "type": "string"
        },
        "section": {
          "type": "boolean",
          "description": "Create a non-rendering Section container with a canvas boundary."
        }
      },
      "required": [
        "layerIds"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "reorder_layer",
    "description": "Move a layer to the front, back, or a specific stack index.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerId": {
          "type": "string"
        },
        "position": {
          "anyOf": [
            {
              "type": "string",
              "enum": [
                "front",
                "back"
              ]
            },
            {
              "type": "number"
            }
          ]
        }
      },
      "required": [
        "layerId",
        "position"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "rename_layer",
    "description": "Rename a layer.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerId": {
          "type": "string"
        },
        "name": {
          "type": "string"
        }
      },
      "required": [
        "layerId",
        "name"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "create_component",
    "description": "Turn a layer into a main component and leave a linked instance in its place.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerId": {
          "type": "string"
        },
        "name": {
          "type": "string",
          "description": "Optional component name."
        }
      },
      "required": [
        "layerId"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "create_instance",
    "description": "Place an instance of a main component at x/y.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "componentId": {
          "type": "string"
        },
        "x": {
          "type": "number"
        },
        "y": {
          "type": "number"
        },
        "width": {
          "type": "number"
        },
        "height": {
          "type": "number"
        },
        "name": {
          "type": "string"
        }
      },
      "required": [
        "componentId",
        "x",
        "y"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "list_styles",
    "description": "List the document's named paint, text and effect styles.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "type": {
          "type": "string",
          "enum": [
            "paint",
            "text",
            "effect"
          ],
          "description": "Optional style type to list."
        }
      }
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false
    }
  },
  {
    "name": "create_style",
    "description": "Create a named style of type paint/text/effect. Provide value explicitly, or fromLayerId (alias fromNodeId) to capture the value from an existing layer. Paint values use { fill?, stroke?, strokeWidth?, fillOpacity?, strokeOpacity? }; text values use { fontFamily?, fontSize?, fontWeight?, italic?, underline?, align?, letterSpacing?, lineHeight? }; effect values use { effects }.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "type": {
          "type": "string",
          "enum": [
            "paint",
            "text",
            "effect"
          ],
          "description": "Style type: one of paint, text, effect."
        },
        "name": {
          "type": "string",
          "description": "Style name."
        },
        "fromLayerId": {
          "type": "string",
          "description": "Optional layer id to capture the style value from (alias: fromNodeId)."
        },
        "fromNodeId": {
          "type": "string",
          "description": "Alias of fromLayerId."
        },
        "value": {
          "type": "object",
          "description": "Optional explicit style value; wins over fromLayerId. Shape depends on type (see tool description)."
        }
      },
      "required": [
        "type",
        "name"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "apply_style",
    "description": "Apply a named style to a layer, writing the style's values onto the layer and recording the style id. type must match the style's type (paint, text, effect).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerId": {
          "type": "string"
        },
        "type": {
          "type": "string",
          "enum": [
            "paint",
            "text",
            "effect"
          ],
          "description": "Style type: one of paint, text, effect."
        },
        "styleId": {
          "type": "string",
          "description": "Id of the style to apply."
        }
      },
      "required": [
        "layerId",
        "type",
        "styleId"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "list_variables",
    "description": "List the document's variables, their collections and values.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "collectionId": {
          "type": "string",
          "description": "Optional collection filter."
        }
      }
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false
    }
  },
  {
    "name": "bind_variable",
    "description": "Bind a layer's fill or stroke to a color variable. The value is materialised from the variable's active mode; target is fill or stroke.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerId": {
          "type": "string"
        },
        "variableId": {
          "type": "string"
        },
        "target": {
          "type": "string",
          "enum": [
            "fill",
            "stroke",
            "opacity",
            "cornerRadius",
            "text",
            "gap",
            "padding"
          ],
          "description": "Binding target: one of fill, stroke (defaults to fill when omitted)."
        }
      },
      "required": [
        "layerId",
        "variableId",
        "target"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "create_path",
    "description": "Create a vector path layer from an SVG path 'd' string (pen/bezier tool). Optionally position it at x/y and set fill, stroke, strokeWidth, and name.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "d": {
          "type": "string",
          "description": "SVG path data, e.g. 'M 0 0 L 100 40 C ...'."
        },
        "x": {
          "type": "number",
          "description": "Optional target x for the path bounds origin."
        },
        "y": {
          "type": "number",
          "description": "Optional target y for the path bounds origin."
        },
        "fill": {
          "type": "string"
        },
        "stroke": {
          "type": "string"
        },
        "strokeWidth": {
          "type": "number"
        },
        "name": {
          "type": "string"
        }
      },
      "required": [
        "d"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "place_image",
    "description": "Import a generated or existing image from a URL or data URL as a native image layer. Optionally place it inside a Frame or group with parentId, and set exact canvas geometry.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "url": {
          "type": "string"
        },
        "parentId": {
          "type": "string",
          "description": "Optional Frame or group that owns this image layer."
        },
        "x": {
          "type": "number"
        },
        "y": {
          "type": "number"
        },
        "width": {
          "type": "number"
        },
        "height": {
          "type": "number"
        },
        "name": {
          "type": "string"
        }
      },
      "required": [
        "url"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "capture_canvas",
    "description": "Capture the whole canvas (or one image layer, given layerId) as a PNG data URL, downscaled so no side exceeds maxSize (default 1024). Use it to visually verify your edits.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerId": {
          "type": "string",
          "description": "Optional image-layer ID to capture instead of the whole page."
        },
        "maxSize": {
          "type": "number",
          "description": "Max width/height in pixels for the returned capture (default 1024)."
        }
      }
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false
    }
  },
  {
    "name": "find_empty_space",
    "description": "Find an empty, non-overlapping coordinate region (x, y) on the canvas to place a new screen or frame.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "width": {
          "type": "number",
          "description": "Desired frame width (default 1440)."
        },
        "height": {
          "type": "number",
          "description": "Desired frame height (default 900)."
        },
        "direction": {
          "type": "string",
          "enum": [
            "auto",
            "right",
            "bottom"
          ],
          "description": "Search direction relative to existing frames (default: 'auto')."
        },
        "padding": {
          "type": "number",
          "description": "Spacing between frames in pixels (default: 80)."
        },
        "nodeId": {
          "type": "string",
          "description": "Optional anchor frame ID to place adjacent to."
        }
      }
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false
    }
  },
  {
    "name": "set_instance_property",
    "description": "Set one typed component property on an instance. Text properties update the bound text layer, boolean properties show or hide the bound layer, and the layout reflows.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "instanceId": {
          "type": "string"
        },
        "name": {
          "type": "string",
          "description": "Property name, for example Label."
        },
        "value": {
          "description": "String, boolean, or instance id, matching the property type."
        }
      },
      "required": [
        "instanceId",
        "name",
        "value"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "set_instance_override",
    "description": "Override part of a component instance. With childId, patch overrides a component layer (text: string, fill: hex colour, visible: boolean); a null value removes that override. Without childId, patch adjusts the instance's own record (layoutMode, playbackMode, playbackStart, cameraId, poster); null clears cameraId/poster.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "instanceId": {
          "type": "string"
        },
        "childId": {
          "type": "string",
          "description": "Optional layer id inside the component."
        },
        "patch": {
          "type": "object",
          "description": "With childId: { text?, fill?, visible? }. Without childId: { layoutMode?, playbackMode?, playbackStart?, cameraId?, poster? }.",
          "properties": {
            "text": {
              "type": [
                "string",
                "null"
              ],
              "description": "Text override; null removes it."
            },
            "fill": {
              "type": [
                "string",
                "null"
              ],
              "description": "Hex colour override; null removes it."
            },
            "visible": {
              "type": [
                "boolean",
                "null"
              ],
              "description": "Visibility override; null removes it."
            },
            "layoutMode": {
              "type": "string"
            },
            "playbackMode": {
              "type": "string"
            },
            "playbackStart": {
              "type": "number"
            },
            "cameraId": {
              "type": [
                "string",
                "null"
              ],
              "description": "Camera id; null clears it."
            },
            "poster": {
              "type": [
                "string",
                "null"
              ],
              "description": "Poster URL; null clears it."
            }
          }
        }
      },
      "required": [
        "instanceId",
        "patch"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "reset_instance_overrides",
    "description": "Clear every layer override of a component instance.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "instanceId": {
          "type": "string"
        }
      },
      "required": [
        "instanceId"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "swap_instance",
    "description": "Point an existing component instance at a different main component. Keeps its box, resets layer overrides.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "instanceId": {
          "type": "string"
        },
        "componentId": {
          "type": "string"
        }
      },
      "required": [
        "instanceId",
        "componentId"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "create_component_variant",
    "description": "Duplicate a main component as another variant in the same variant group. The first variant is named Default when the source has no variant name yet.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "sourceComponentId": {
          "type": "string",
          "description": "Main component to duplicate."
        },
        "variantName": {
          "type": "string",
          "description": "Name of the new variant, for example Dark."
        },
        "name": {
          "type": "string",
          "description": "Optional display name for the new component."
        }
      },
      "required": [
        "sourceComponentId",
        "variantName"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "create_component_variants_batch",
    "description": "Create multiple sibling component variants from property sets in one document transaction. Each result reports created or error.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "sourceComponentId": {
          "type": "string",
          "description": "Main component to duplicate."
        },
        "variants": {
          "type": "array",
          "description": "Variant property maps, for example [{ State: 'Default' }, { State: 'Hover' }].",
          "items": {
            "type": "object",
            "additionalProperties": {
              "type": "string"
            }
          }
        }
      },
      "required": [
        "sourceComponentId",
        "variants"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "update_component_layers",
    "description": "Patch layers inside a main component, including a variant that is not on the page. Each patch merges onto the matching layer. Use this to give Hover, Pressed or Disabled variants their own fills, strokes and copy after the variants are created.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "componentId": {
          "type": "string",
          "description": "Main component that owns the layers."
        },
        "patches": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "layerId": {
                "type": "string"
              },
              "patch": {
                "type": "object",
                "additionalProperties": true
              }
            },
            "required": [
              "layerId",
              "patch"
            ]
          }
        },
        "componentPropertyDefinitions": {
          "type": "object",
          "description": "Text, boolean and instance-swap properties for this component. Layers point at them with propertyRefs.",
          "additionalProperties": {
            "type": "object",
            "properties": {
              "type": {
                "type": "string",
                "enum": [
                  "text",
                  "boolean",
                  "instanceSwap",
                  "variant"
                ]
              },
              "defaultValue": {}
            },
            "required": [
              "type"
            ]
          }
        }
      },
      "required": [
        "componentId"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "list_component_variants",
    "description": "List the variants that share a component's variant group. Give componentId or variantGroupId.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "componentId": {
          "type": "string",
          "description": "Any component in the group."
        },
        "variantGroupId": {
          "type": "string",
          "description": "Variant group id."
        }
      }
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false
    }
  },
  {
    "name": "create_component_variant_matrix",
    "description": "Create the Cartesian product of variant axes on a component master, persisting all documents in the active canvas document.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "sourceComponentId": {
          "type": "string"
        },
        "axes": {
          "type": "object",
          "description": "Axis names mapped to arrays of values, for example { State: [Default, Hover], Size: [M, L] }.",
          "additionalProperties": {
            "type": "array",
            "items": {
              "type": "string"
            }
          }
        }
      },
      "required": [
        "sourceComponentId",
        "axes"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "list_instance_variant_properties",
    "description": "List the current property values and available axis values for a component instance.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "instanceId": {
          "type": "string"
        }
      },
      "required": [
        "instanceId"
      ]
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false
    }
  },
  {
    "name": "set_instance_variant",
    "description": "Swap a component instance to a named variant or property map from the same group. Keeps the instance's box and resets layer overrides (same behaviour as swap_instance).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "instanceId": {
          "type": "string"
        },
        "variantName": {
          "type": "string"
        },
        "properties": {
          "type": "object",
          "description": "Variant property map, for example { State: Hover }.",
          "additionalProperties": {
            "type": "string"
          }
        }
      },
      "required": [
        "instanceId"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "create_variable_collection",
    "description": "Create a variable collection with an optional list of extra modes. A Default mode is always created first.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Collection name."
        },
        "modes": {
          "type": "array",
          "description": "Optional additional modes: mode name strings or { id?, name? } objects.",
          "items": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "object",
                "properties": {
                  "id": {
                    "type": "string"
                  },
                  "name": {
                    "type": "string"
                  }
                }
              }
            ]
          }
        }
      },
      "required": [
        "name"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "add_variable_mode",
    "description": "Add a mode to a variable collection; every variable's value is copied from the default mode. Returns modeId and modeName.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "collectionId": {
          "type": "string",
          "description": "Target collection id."
        },
        "name": {
          "type": "string",
          "description": "New mode name."
        }
      },
      "required": [
        "collectionId",
        "name"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "create_variable",
    "description": "Create a typed variable (color, number, string, boolean) in a collection. valuesByMode maps mode ids to values; missing modes fall back to the default mode's value.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "collectionId": {
          "type": "string"
        },
        "type": {
          "type": "string",
          "enum": [
            "color",
            "number",
            "string",
            "boolean"
          ],
          "description": "Variable type: one of color, number, string, boolean (VARIABLE_TYPES)."
        },
        "name": {
          "type": "string"
        },
        "value": {
          "description": "Optional initial value for every mode; valuesByMode overrides individual modes."
        },
        "valuesByMode": {
          "type": "object",
          "description": "Optional { [modeId]: value } map. Missing modes inherit the default mode's value."
        }
      },
      "required": [
        "collectionId",
        "type",
        "name"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "set_variable_value",
    "description": "Set a variable's value for one mode (default mode when modeId is omitted).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "variableId": {
          "type": "string"
        },
        "modeId": {
          "type": "string"
        },
        "value": {}
      },
      "required": [
        "variableId",
        "value"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "set_active_mode",
    "description": "Switch a collection's active mode and re-resolve bound properties. Give exactly one of collectionId or layerId (layerId switches the collection its bound variable belongs to). modeId must be one of that collection's modes.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerId": {
          "type": "string",
          "description": "Layer bound to a variable in the target collection."
        },
        "collectionId": {
          "type": "string",
          "description": "Target collection id."
        },
        "modeId": {
          "type": "string",
          "description": "Mode to activate."
        }
      },
      "required": [
        "modeId"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "set_frame_slot",
    "description": "Mark a frame or container as a design system component slot with recommended component names (or clear it with null).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "frameId": {
          "type": "string",
          "description": "Target frame or container ID."
        },
        "slot": {
          "type": [
            "array",
            "null"
          ],
          "items": {
            "type": "string"
          },
          "description": "List of recommended component names, e.g. ['Button', 'IconButton'], or null to clear."
        }
      },
      "required": [
        "frameId"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "get_frame_slot",
    "description": "Get the declared component slot recommendations for a frame.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "frameId": {
          "type": "string",
          "description": "Target frame ID."
        }
      },
      "required": [
        "frameId"
      ]
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false
    }
  },
  {
    "name": "set_code_connect",
    "description": "Set Code Connect production code mapping for a component or instance layer.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerId": {
          "type": "string",
          "description": "Target layer or component ID."
        },
        "componentName": {
          "type": "string",
          "description": "Production component name (e.g. Button)."
        },
        "importPath": {
          "type": "string",
          "description": "Import path (e.g. @/components/ui/button)."
        },
        "template": {
          "type": "string",
          "description": "JSX template string with {propName} placeholders."
        }
      },
      "required": [
        "layerId",
        "componentName"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "set_text_range_style",
    "description": "Apply a style to a character range [start, end) of a text layer, splitting and merging text runs. start/end are integer character offsets with 0 <= start < end <= text length. style is a partial typography object, e.g. { fontWeight: 'bold', color: '#ff0000' }.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerId": {
          "type": "string",
          "description": "Text layer id."
        },
        "start": {
          "type": "number",
          "description": "First character offset (inclusive)."
        },
        "end": {
          "type": "number",
          "description": "End character offset (exclusive)."
        },
        "style": {
          "type": "object",
          "description": "Partial text style applied to the range, e.g. { fontWeight, fontSize, color }."
        }
      },
      "required": [
        "layerId",
        "start",
        "end",
        "style"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "get_path_nodes",
    "description": "Read a path layer's anchors and handles. Each point has x, y plus optional in/out handle arrays ([dx, dy]) and close/type flags.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerId": {
          "type": "string",
          "description": "Path layer id."
        }
      },
      "required": [
        "layerId"
      ]
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false
    }
  },
  {
    "name": "edit_path_nodes",
    "description": "Edit a path layer's anchors and handles with a list of operations applied in order. move uses index plus x/y (absolute) or dx/dy (delta); insert/add takes index and x/y or point; delete/remove takes index or indices; setHandles takes index and handles { in?, out? } or top-level in/out; setType takes index and type/close/value.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerId": {
          "type": "string",
          "description": "Path layer id."
        },
        "ops": {
          "type": "array",
          "description": "Operations applied in order.",
          "items": {
            "type": "object",
            "properties": {
              "op": {
                "type": "string",
                "enum": [
                  "move",
                  "insert",
                  "add",
                  "delete",
                  "remove",
                  "setHandles",
                  "setType"
                ],
                "description": "Operation kind."
              },
              "index": {
                "type": "number",
                "description": "Zero-based anchor index."
              },
              "indices": {
                "type": "array",
                "items": {
                  "type": "number"
                },
                "description": "Anchor indices for delete/remove."
              },
              "x": {
                "type": "number",
                "description": "Absolute x or new anchor x."
              },
              "y": {
                "type": "number",
                "description": "Absolute y or new anchor y."
              },
              "dx": {
                "type": "number",
                "description": "Relative x delta for move."
              },
              "dy": {
                "type": "number",
                "description": "Relative y delta for move."
              },
              "point": {
                "type": "object",
                "description": "Full anchor object for move/insert, e.g. { x, y, in?, out?, close? }."
              },
              "in": {
                "description": "Incoming bezier handle as [dx, dy] (or null).",
                "anyOf": [
                  {
                    "type": "array",
                    "items": {
                      "type": "number"
                    }
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "out": {
                "description": "Outgoing bezier handle as [dx, dy] (or null).",
                "anyOf": [
                  {
                    "type": "array",
                    "items": {
                      "type": "number"
                    }
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "handles": {
                "type": "object",
                "description": "Handle patch for setHandles: { in?, out? }."
              },
              "type": {
                "description": "Anchor type for setType."
              },
              "close": {
                "type": "boolean",
                "description": "Close/open flag for setType."
              }
            },
            "required": [
              "op"
            ]
          }
        }
      },
      "required": [
        "layerId",
        "ops"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "align_layers",
    "description": "Align one or more layers along an edge or center line. relativeTo controls the reference box: the whole selection, the first listed layer, or the shared parent frame.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerIds": {
          "type": "array",
          "items": {
            "type": "string"
          },
          "minItems": 1,
          "description": "Layer IDs to align."
        },
        "align": {
          "type": "string",
          "enum": [
            "left",
            "center",
            "right",
            "top",
            "middle",
            "bottom"
          ],
          "description": "Edge or center line to align to."
        },
        "relativeTo": {
          "type": "string",
          "enum": [
            "selection",
            "first",
            "parent"
          ],
          "description": "Reference box: selection bounds (default), the first layer's bounds, or the shared parent's bounds."
        }
      },
      "required": [
        "layerIds",
        "align"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "distribute_layers",
    "description": "Distribute three or more layers along an axis. With spacing, the first layer stays anchored and each following layer is placed at that fixed gap; without spacing, the outermost layers stay anchored and the gaps between all layers are equalized.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerIds": {
          "type": "array",
          "items": {
            "type": "string"
          },
          "minItems": 3,
          "description": "Layer IDs to distribute (at least three)."
        },
        "axis": {
          "type": "string",
          "enum": [
            "horizontal",
            "vertical"
          ],
          "description": "Axis along which the layers are distributed."
        },
        "spacing": {
          "type": "number",
          "description": "Optional fixed edge-to-edge gap in pixels. Omit to equalize the existing spacing."
        }
      },
      "required": [
        "layerIds",
        "axis"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "create_frame",
    "description": "Create a rectangle/frame at exact geometry. For UI containers, default to Auto-Layout (horizontal or vertical): pass layout explicitly with 4-multiple gap and padding. Reserve layout none for posters, free-form art, or intentional absolute placement.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "x": {
          "type": "number",
          "description": "Frame origin x."
        },
        "y": {
          "type": "number",
          "description": "Frame origin y."
        },
        "width": {
          "type": "number",
          "description": "Frame width."
        },
        "height": {
          "type": "number",
          "description": "Frame height."
        },
        "name": {
          "type": "string",
          "description": "Optional layer name."
        },
        "fill": {
          "type": "string",
          "description": "Optional fill colour."
        },
        "parentId": {
          "type": "string",
          "description": "Optional parent frame ID to nest this frame inside. Pass null to force a top-level frame."
        },
        "layout": {
          "type": "string",
          "enum": [
            "none",
            "horizontal",
            "vertical"
          ],
          "description": "For UI containers pass 'horizontal' or 'vertical'. Omission preserves the legacy unmanaged fallback; use 'none' explicitly for posters, free-form art, or intentional absolute placement."
        },
        "gap": {
          "type": "number",
          "description": "Optional spacing between Auto-Layout children."
        },
        "padding": {
          "type": "number",
          "description": "Optional inner padding for Auto-Layout."
        }
      },
      "required": [
        "x",
        "y",
        "width",
        "height"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "ungroup_layers",
    "description": "Ungroup a group or frame, releasing its direct children into the parent level.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "groupId": {
          "type": "string",
          "description": "ID of the group or frame to ungroup."
        }
      },
      "required": [
        "groupId"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "find_layers",
    "description": "Read-only layer search by case-insensitive name substring and/or kind. Returns matching ids, names, kinds, and bounds.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "description": "Optional case-insensitive name substring."
        },
        "kind": {
          "type": "string",
          "description": "Optional layer kind (rect, text, image, group, frame, ...)."
        }
      }
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false
    }
  },
  {
    "name": "undo",
    "description": "Undo editor history steps (default one).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "steps": {
          "type": "integer",
          "minimum": 1,
          "description": "Optional number of undo steps (default 1)."
        }
      }
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "redo",
    "description": "Redo editor history steps (default one).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "steps": {
          "type": "integer",
          "minimum": 1,
          "description": "Optional number of redo steps (default 1)."
        }
      }
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "boolean_combine",
    "description": "Combine layers into a boolean group (union, subtract, intersect or exclude), then select it. Without layerIds the current selection is used.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "operation": {
          "type": "string",
          "enum": [
            "union",
            "subtract",
            "intersect",
            "exclude"
          ],
          "description": "Boolean operation to apply."
        },
        "layerIds": {
          "type": "array",
          "items": {
            "type": "string"
          },
          "description": "Optional operand layer IDs; defaults to the current selection."
        }
      },
      "required": [
        "operation"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "set_constraints",
    "description": "Set or clear layout constraints on layers (how they follow their parent frame when it resizes). Only meaningful for children of frames/groups.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerIds": {
          "type": "array",
          "items": {
            "type": "string"
          },
          "description": "Target layer IDs; defaults to the current selection."
        },
        "horizontal": {
          "type": "string",
          "enum": [
            "left",
            "right",
            "leftRight",
            "center",
            "scale"
          ],
          "description": "Optional horizontal mode; omitted keeps the existing one."
        },
        "vertical": {
          "type": "string",
          "enum": [
            "top",
            "bottom",
            "topBottom",
            "center",
            "scale"
          ],
          "description": "Optional vertical mode; omitted keeps the existing one."
        },
        "clear": {
          "type": "boolean",
          "description": "Remove all constraints from the layers instead of setting them."
        }
      }
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "export_layers",
    "description": "Export layers to a base64 PNG data URL: a single layer rasterized alone, or several composited into one image cropped to their union bounds.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerIds": {
          "type": "array",
          "items": {
            "type": "string"
          },
          "description": "Target layer IDs; defaults to the current selection."
        },
        "scale": {
          "type": "number",
          "description": "Optional export scale multiplier (default 1)."
        },
        "includeDataUrl": {
          "type": "boolean",
          "description": "Return the full data URL instead of a short preview."
        }
      }
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false
    }
  },
  {
    "name": "new_document",
    "description": "Create and open a new blank VOO design document. Fails if the current document has unsaved changes unless force is true.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "width": {
          "type": "number",
          "description": "Canvas width in pixels (default 1440).",
          "default": 1440
        },
        "height": {
          "type": "number",
          "description": "Canvas height in pixels (default 900).",
          "default": 900
        },
        "name": {
          "type": "string",
          "description": "Document name (default \"Untitled\").",
          "default": "Untitled"
        },
        "force": {
          "type": "boolean",
          "description": "Force creation even if the current document has unsaved changes (default false).",
          "default": false
        }
      }
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "resize_document",
    "description": "Resize the active canvas document dimensions (width, height in pixels).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "width": {
          "type": "number",
          "description": "New document width in pixels."
        },
        "height": {
          "type": "number",
          "description": "New document height in pixels."
        }
      },
      "required": [
        "width",
        "height"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "inspect_layout",
    "description": "Read-only structured layout QA for the current design (or one subtree). Returns a score, nodeCount and a problems list: {kind, severity, layerIds, message, fix}. Kinds include clipped, overflow, overlap, contrast, offGrid, misalignment, typeScale, hierarchy, repetition, composition, spacing, decoration. Call this after multi-step edits instead of guessing from a screenshot.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "rootId": {
          "type": "string",
          "description": "Optional layer id to review only that subtree."
        }
      }
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false
    }
  },
  {
    "name": "export_code",
    "description": "Export the current selection (or the whole page) as handoff code. Formats: \"html\" (standalone document + Tailwind utilities), \"react\" (single JSX component) or \"css\" (semantic classes + matching HTML skeleton). Returns {code, fileName, language, format, scope, warnings, totalChars, truncated}. Large documents are truncated at maxChars (default 48000) — ask for a smaller scope or a bigger maxChars when that happens.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "format": {
          "type": "string",
          "enum": [
            "html",
            "react",
            "css"
          ],
          "description": "html | react | css (default html)."
        },
        "scope": {
          "type": "string",
          "enum": [
            "selection",
            "page"
          ],
          "description": "selection (default) | page."
        },
        "layerIds": {
          "type": "array",
          "items": {
            "type": "string"
          },
          "description": "Optional explicit layer ids to export; defaults to the current selection."
        },
        "maxChars": {
          "type": "number",
          "description": "Code budget before truncation (default 48000)."
        }
      }
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false
    }
  },
  {
    "name": "generate_vector",
    "description": "Generate original vector artwork (logo, emblem, icon, editorial illustration, mascot) for a prompt and place it on the canvas as crisp editable vector paths. Automatically uses Unlimited-SVG (via flat concept raster + Unlimited-SVG local vector model) when installed for studio-grade curves and clean layers, falling back to LLM SVG when unavailable. Qwen-SVG (experimental, opt-in) can be chosen explicitly. Returns {layerIds, groupId, width, height, method, warnings}.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "prompt": {
          "type": "string",
          "description": "What to draw: subject, style, palette, composition."
        },
        "width": {
          "type": "number",
          "description": "Target width in px (default 400)."
        },
        "height": {
          "type": "number",
          "description": "Target height in px (default 400)."
        },
        "x": {
          "type": "number",
          "description": "Optional canvas x for the artwork origin."
        },
        "y": {
          "type": "number",
          "description": "Optional canvas y for the artwork origin."
        },
        "name": {
          "type": "string",
          "description": "Optional group/layer name."
        },
        "method": {
          "type": "string",
          "enum": [
            "auto",
            "unlimited-svg",
            "qwen-svg",
            "llm"
          ],
          "description": "Vector generation engine: 'auto' (default, prefers Unlimited-SVG when installed), 'unlimited-svg', 'qwen-svg' (experimental local model), or 'llm'."
        }
      },
      "required": [
        "prompt"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "vectorize_image",
    "description": "Convert a raster layer to editable vector artwork. Local tracing is the default for flat logos, marks, icons or posters. Method rustorizer runs the local Rustorizer WASM vectorizer for smooth curves, circles and gradients. Explicit unlimited-svg sends the image to the configured multimodal SVG provider. mode=line traces stroke centerlines (text, icons, line art) and emits editable stroked paths instead of filled outlines.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerId": {
          "type": "string",
          "description": "Image layer to trace."
        },
        "method": {
          "type": "string",
          "enum": [
            "local",
            "rustorizer",
            "unlimited-svg"
          ],
          "description": "Vectorization method (default local)."
        },
        "mode": {
          "type": "string",
          "enum": [
            "fill",
            "line"
          ],
          "description": "fill (default) traces closed filled outlines; line traces stroke centerlines for text, icons and line art. Line mode uses the local tracer."
        },
        "threshold": {
          "type": "number",
          "description": "Line mode ink luminance cutoff 0-255 (default 128); transparent sources use alpha instead."
        },
        "detail": {
          "type": "number",
          "description": "Line mode detail 1-10 (default 5); higher keeps more vertices and shorter strokes."
        },
        "strokeWidth": {
          "type": "number",
          "description": "Line mode stroke width in bitmap pixels (default 1)."
        },
        "colors": {
          "type": "number",
          "description": "Palette size 2-16 (default 6)."
        },
        "minArea": {
          "type": "number",
          "description": "Drop contours smaller than this pixel area (default 24)."
        },
        "width": {
          "type": "number",
          "description": "Output width (default: source width)."
        },
        "height": {
          "type": "number",
          "description": "Output height (default: keep aspect)."
        },
        "x": {
          "type": "number",
          "description": "Optional canvas x (default: right of source)."
        },
        "y": {
          "type": "number",
          "description": "Optional canvas y."
        },
        "name": {
          "type": "string"
        }
      },
      "required": [
        "layerId"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "edit_image",
    "description": "Edit an existing image layer with the configured image provider: remove-background (cutout) or replace-background (prompt describes the new background). Requires agent.imageProviderId / imageModelId and an http(s) or embedded source image. Places the result as a new image layer next to the source.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "operation": {
          "type": "string",
          "enum": [
            "remove-background",
            "replace-background"
          ]
        },
        "layerId": {
          "type": "string",
          "description": "Source image layer."
        },
        "prompt": {
          "type": "string",
          "description": "Required for replace-background; describes the new background."
        },
        "name": {
          "type": "string"
        }
      },
      "required": [
        "operation",
        "layerId"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "upscale_image",
    "description": "Super-resolve (upscale) an existing image layer 2x or 4x on-device using the local RealESRGAN ONNX model, placing the sharper high-resolution layer next to the source on the canvas.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "layerId": {
          "type": "string",
          "description": "Source image layer ID to upscale."
        },
        "scale": {
          "type": "number",
          "enum": [
            2,
            4
          ],
          "description": "Upscale factor: 2 or 4 (default 2)."
        },
        "name": {
          "type": "string",
          "description": "Optional name for the upscaled layer."
        }
      },
      "required": [
        "layerId"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "stock_image",
    "description": "Search Openverse, with Wikimedia Commons fallback, for an openly licensed photo matching a query and place it on the canvas. Network required. Returns {layerIds, attributions}. Query with 1-4 concrete nouns, not abstract concepts.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "query": {
          "type": "string",
          "description": "Concrete search terms, e.g. \"fern frond macro\"."
        },
        "count": {
          "type": "number",
          "description": "1-4 images (default 1)."
        },
        "x": {
          "type": "number"
        },
        "y": {
          "type": "number"
        },
        "width": {
          "type": "number"
        },
        "height": {
          "type": "number"
        }
      },
      "required": [
        "query"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "create_icon",
    "description": "Insert an editable vector icon from the built-in icon set (e.g. 'search', 'settings', 'user', 'bell', 'heart', 'download', 'chevron-right', 'arrow-left', etc.) onto the canvas.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "icon": {
          "type": "string",
          "description": "Icon name, e.g. 'search', 'home', 'user', 'settings', 'bell', 'mail', 'heart', 'folder', 'plus'."
        },
        "x": {
          "type": "number",
          "description": "Canvas x position (optional; defaults to next available space)."
        },
        "y": {
          "type": "number",
          "description": "Canvas y position (optional; defaults to 0)."
        },
        "size": {
          "type": "number",
          "description": "Icon size in pixels (default 24)."
        },
        "color": {
          "type": "string",
          "description": "Icon stroke color, e.g. '#ffffff' or '#171717'."
        },
        "strokeWidth": {
          "type": "number",
          "description": "Icon stroke width in pixels (default 2)."
        },
        "name": {
          "type": "string",
          "description": "Optional layer name."
        }
      },
      "required": [
        "icon"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "list_comments",
    "description": "List review comments on the active page, optionally only unresolved threads.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "openOnly": {
          "type": "boolean"
        }
      }
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false
    }
  },
  {
    "name": "create_comment",
    "description": "Create an undoable review comment at canvas coordinates.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "x": {
          "type": "number"
        },
        "y": {
          "type": "number"
        },
        "body": {
          "type": "string"
        },
        "author": {
          "type": "string"
        }
      },
      "required": [
        "x",
        "y",
        "body"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "reply_comment",
    "description": "Reply to a review comment thread.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "commentId": {
          "type": "string"
        },
        "body": {
          "type": "string"
        },
        "author": {
          "type": "string"
        }
      },
      "required": [
        "commentId",
        "body"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "resolve_comment",
    "description": "Mark a review comment thread resolved or reopen it.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "commentId": {
          "type": "string"
        },
        "resolved": {
          "type": "boolean"
        }
      },
      "required": [
        "commentId",
        "resolved"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "delete_comment",
    "description": "Delete a review comment thread and its replies.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "commentId": {
          "type": "string"
        }
      },
      "required": [
        "commentId"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "place_model3d",
    "description": "Import a binary .glb 3D model onto the canvas as a native model3d layer, or update an existing model3d layer in place. Accepts a local filePath (for example exported by Forma MCP), glbBase64, or a URL. When generated with Forma, pass formaScript so later turns can inspect and incrementally refine the model.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "filePath": {
          "type": "string",
          "description": "Local path to a .glb file on disk (desktop app)."
        },
        "glbBase64": {
          "type": "string",
          "description": "Base64-encoded .glb bytes (or data URL)."
        },
        "url": {
          "type": "string",
          "description": "HTTP/HTTPS/blob/data URL to a .glb file."
        },
        "replaceLayerId": {
          "type": "string",
          "description": "Optional existing model3d layer ID to update in place while preserving its position and camera."
        },
        "formaScript": {
          "type": "string",
          "description": "Optional Forma-Pipe source script stored on the model3d layer for iterative editing."
        },
        "generator": {
          "type": "string",
          "description": "Optional generator tag (defaults to \"forma\" when formaScript is provided)."
        },
        "parentId": {
          "type": "string",
          "description": "Optional Frame or group that owns this 3D layer."
        },
        "x": {
          "type": "number"
        },
        "y": {
          "type": "number"
        },
        "width": {
          "type": "number"
        },
        "height": {
          "type": "number"
        },
        "name": {
          "type": "string"
        }
      }
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "edit_model3d",
    "description": "Edit a native model3d layer: rotation, camera, material, colour, exposure, environment, wireframe or scale. Pass keyframe to write one animatable property at a time instead of changing the base model.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "nodeId": {
          "type": "string",
          "description": "Existing model3d layer id."
        },
        "rotation": {
          "type": "object",
          "properties": {
            "x": {
              "type": "number"
            },
            "y": {
              "type": "number"
            },
            "z": {
              "type": "number"
            }
          }
        },
        "camera": {
          "type": "object",
          "properties": {
            "azimuth": {
              "type": "number"
            },
            "elevation": {
              "type": "number"
            },
            "distance": {
              "type": "number"
            },
            "fov": {
              "type": "number"
            }
          }
        },
        "color": {
          "type": "string",
          "description": "#rrggbb"
        },
        "metalness": {
          "type": "number",
          "description": "0..1"
        },
        "roughness": {
          "type": "number",
          "description": "0..1"
        },
        "exposure": {
          "type": "number"
        },
        "environment": {
          "type": "string",
          "enum": [
            "studio",
            "neutral"
          ]
        },
        "wireframe": {
          "type": "boolean"
        },
        "scale": {
          "type": "number"
        },
        "materialGraph": {
          "type": "object",
          "description": "Full material graph { nodes: [{ id, type, value?, op?, inputs? }], output }. Types: color, texture, metalness, roughness, exposure, environment, math (add|multiply|mix|clamp)."
        },
        "keyframe": {
          "type": "object",
          "description": "Optional Motion keyframe instead of a base-model edit.",
          "properties": {
            "property": {
              "type": "string",
              "description": "e.g. modelRotationY, cameraAzimuth, cameraFov, metalness"
            },
            "time": {
              "type": "number",
              "description": "Seconds on the document timeline."
            },
            "value": {
              "type": "number",
              "description": "Defaults to the current model value for model properties."
            }
          },
          "required": [
            "property",
            "time"
          ]
        }
      },
      "required": [
        "nodeId"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "storyboard_edit",
    "description": "Edit the Storyboard that is currently open in the editor. Operations: read, add a shot (optionally with a video URL), split at a source time, trim in/out, move a shot, ripple delete, set a transition, set the subtitle window, set volume/mute/fades, change caption text, undo or redo, export. Returns the current shots, SRT and history availability. Use this when the user asks to change shots, order, trims, transitions, subtitles or clip audio; all edits use the Storyboard's own undo history. Planning: For a complex video brief, plan before generating: script, shot composition and reference assets first, then stills through the existing image tool only after separate image-cost approval, and stop for user approval before any clip generation. The user must choose the mode explicitly (llm_animation or video_model); never switch silently and never submit paid media in llm_animation. Target edits by stable shot id, aspect ratio, duration, references and continuity impact. After clips exist, compare each shot with the approved board and flag mismatches; receipts are evidence only, so never resubmit a shot automatically.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "op": {
          "type": "string",
          "enum": [
            "read",
            "add",
            "split",
            "trim",
            "move",
            "ripple_delete",
            "transition",
            "subtitle",
            "audio",
            "caption",
            "undo",
            "redo",
            "export",
            "plan",
            "revise",
            "postcheck"
          ]
        },
        "index": {
          "type": "integer",
          "description": "Shot index (0-based)."
        },
        "time": {
          "type": "number",
          "description": "Source time for split, in seconds."
        },
        "inPoint": {
          "type": "number"
        },
        "outPoint": {
          "type": "number"
        },
        "from": {
          "type": "integer"
        },
        "to": {
          "type": "integer"
        },
        "type": {
          "type": "string",
          "enum": [
            "none",
            "dissolve"
          ]
        },
        "duration": {
          "type": "number"
        },
        "subtitleIn": {
          "type": "number"
        },
        "subtitleOut": {
          "type": "number"
        },
        "volume": {
          "type": "number"
        },
        "muted": {
          "type": "boolean"
        },
        "fadeIn": {
          "type": "number"
        },
        "fadeOut": {
          "type": "number"
        },
        "text": {
          "type": "string"
        },
        "videoUrl": {
          "type": "string",
          "description": "For add: a playable video URL for the new shot."
        },
        "width": {
          "type": "number"
        },
        "height": {
          "type": "number"
        },
        "target": {
          "type": "string",
          "description": "Stable shot id for a targeted edit; resolved to its current index."
        },
        "brief": {
          "type": "string"
        },
        "aspectRatio": {
          "type": "string",
          "enum": [
            "16:9",
            "9:16",
            "1:1",
            "4:3",
            "21:9"
          ]
        },
        "totalSeconds": {
          "type": "number"
        },
        "style": {
          "type": "string"
        },
        "mode": {
          "type": "string",
          "enum": [
            "llm_animation",
            "video_model"
          ]
        },
        "shots": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "references": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "continuity": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "plan": {
          "type": "object"
        },
        "capabilities": {
          "type": "object"
        },
        "observations": {
          "type": "object"
        },
        "durationTolerance": {
          "type": "number"
        },
        "subject": {
          "type": "string"
        },
        "framing": {
          "type": "string"
        },
        "brand": {
          "type": "string"
        },
        "motion": {
          "type": "string"
        },
        "objects": {
          "type": "array",
          "items": {
            "type": "string"
          }
        }
      },
      "required": [
        "op"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "clip_edit",
    "description": "Edit the Storyboard that is currently open in the editor. Operations: read, add a shot (optionally with a video URL), split at a source time, trim in/out, move a shot, ripple delete, set a transition, set the subtitle window, set volume/mute/fades, change caption text, undo or redo, export. Returns the current shots, SRT and history availability. Use this when the user asks to change shots, order, trims, transitions, subtitles or clip audio; all edits use the Storyboard's own undo history. Planning: For a complex video brief, plan before generating: script, shot composition and reference assets first, then stills through the existing image tool only after separate image-cost approval, and stop for user approval before any clip generation. The user must choose the mode explicitly (llm_animation or video_model); never switch silently and never submit paid media in llm_animation. Target edits by stable shot id, aspect ratio, duration, references and continuity impact. After clips exist, compare each shot with the approved board and flag mismatches; receipts are evidence only, so never resubmit a shot automatically. This is the clip-level alias of storyboard_edit; prefer storyboard_edit when both are available.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "op": {
          "type": "string",
          "enum": [
            "read",
            "add",
            "split",
            "trim",
            "move",
            "ripple_delete",
            "transition",
            "subtitle",
            "audio",
            "caption",
            "undo",
            "redo",
            "export",
            "plan",
            "revise",
            "postcheck"
          ]
        },
        "index": {
          "type": "integer",
          "description": "Shot index (0-based)."
        },
        "time": {
          "type": "number",
          "description": "Source time for split, in seconds."
        },
        "inPoint": {
          "type": "number"
        },
        "outPoint": {
          "type": "number"
        },
        "from": {
          "type": "integer"
        },
        "to": {
          "type": "integer"
        },
        "type": {
          "type": "string",
          "enum": [
            "none",
            "dissolve"
          ]
        },
        "duration": {
          "type": "number"
        },
        "subtitleIn": {
          "type": "number"
        },
        "subtitleOut": {
          "type": "number"
        },
        "volume": {
          "type": "number"
        },
        "muted": {
          "type": "boolean"
        },
        "fadeIn": {
          "type": "number"
        },
        "fadeOut": {
          "type": "number"
        },
        "text": {
          "type": "string"
        },
        "videoUrl": {
          "type": "string",
          "description": "For add: a playable video URL for the new shot."
        },
        "width": {
          "type": "number"
        },
        "height": {
          "type": "number"
        },
        "target": {
          "type": "string",
          "description": "Stable shot id for a targeted edit; resolved to its current index."
        },
        "brief": {
          "type": "string"
        },
        "aspectRatio": {
          "type": "string",
          "enum": [
            "16:9",
            "9:16",
            "1:1",
            "4:3",
            "21:9"
          ]
        },
        "totalSeconds": {
          "type": "number"
        },
        "style": {
          "type": "string"
        },
        "mode": {
          "type": "string",
          "enum": [
            "llm_animation",
            "video_model"
          ]
        },
        "shots": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "references": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "continuity": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "plan": {
          "type": "object"
        },
        "capabilities": {
          "type": "object"
        },
        "observations": {
          "type": "object"
        },
        "durationTolerance": {
          "type": "number"
        },
        "subject": {
          "type": "string"
        },
        "framing": {
          "type": "string"
        },
        "brand": {
          "type": "string"
        },
        "motion": {
          "type": "string"
        },
        "objects": {
          "type": "array",
          "items": {
            "type": "string"
          }
        }
      },
      "required": [
        "op"
      ]
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": true
    }
  },
  {
    "name": "lint_design",
    "description": "Read-only design quality review with scores, node IDs and suggested fixes.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "rootId": {
          "type": "string"
        }
      }
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false
    }
  },
  {
    "name": "voo_status",
    "description": "Get VOO connection status and a read-only live previewUrl for the same canvas/document. After creating a design, return this URL to the user so compatible clients can open it beside the conversation. Links expire when the source canvas/document changes.",
    "inputSchema": {
      "type": "object",
      "properties": {}
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false
    }
  }
];
export function buildMcpTools() { return tools; }
