"""Scalar bridge nodes with socketless authoring widgets and typed outputs."""
from __future__ import annotations
import secrets
from comfy_api.latest import io
from .errors import BridgeError, require
from .parameters import configured_fields, normalize, seed_schema
from .protocol import BRIDGE_MAX_SEED, NODE_CATEGORY, RESOLUTION_TIERS

def text(name, default="", **kwargs):
    return io.String.Input(name, default=default, socketless=True, **kwargs)

def binding(param_id, label, source):
    return [text("param_id", param_id), text("label", label, advanced=True),
            text("source_json", source)]

def check_graph(cls):
    """Defense for direct native /prompt execution, including file-only workflows."""
    prompt = getattr(getattr(cls, "hidden", None), "prompt", None)
    if prompt:
        from .manifest import validate_node_uniqueness
        validate_node_uniqueness(prompt)

class VPSeed(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(node_id="VP_Seed", display_name="PS Seed", category=NODE_CATEGORY,
            inputs=[text("param_id", "seed"), text("label", "Seed", advanced=True),
                    io.Int.Input("value", default=42, min=0, max=BRIDGE_MAX_SEED, socketless=True),
                    io.Combo.Input("mode", options=["fixed", "random"], default="fixed", socketless=True)],
            outputs=[io.Int.Output("seed")], hidden=[io.Hidden.extra_pnginfo, io.Hidden.prompt],
            has_intermediate_output=True)

    @classmethod
    def execute(cls, param_id="seed", label="Seed", value=42, mode="fixed"):
        check_graph(cls)
        configured_fields("VP_Seed", dict(param_id=param_id, label=label, value=value, mode=mode))
        extra = getattr(getattr(cls, "hidden", None), "extra_pnginfo", None) or {}
        require(mode == "fixed" or not extra.get("ps_bridge_v3"), "BINDING_INVALID", "Prepared Seed must be fixed before execution")
        actual = secrets.randbelow(BRIDGE_MAX_SEED + 1) if mode == "random" else normalize(seed_schema(), value)
        return io.NodeOutput(actual, ui={"actual_seed": [actual]})

    @classmethod
    def fingerprint_inputs(cls, mode="fixed", **kwargs):
        return float("nan") if mode == "random" else kwargs.get("value", 42)

class VPSlider(io.ComfyNode):
    # Existing API exports can reference the former second output.
    node_id = "VP_Slider"
    @classmethod
    def define_schema(cls):
        integer = cls.node_id == "VP_SliderInt"
        scalar = io.Int if integer else io.Float
        step = 1 if integer else 0.01
        outputs = [scalar.Output("value")]
        if cls.node_id == "VP_Slider":
            outputs.append(io.Int.Output("int"))
        return io.Schema(node_id=cls.node_id, display_name="PS Slider", category=NODE_CATEGORY,
            is_dev_only=cls.node_id == "VP_Slider",
            inputs=[scalar.Input(name, default=default, min=-BRIDGE_MAX_SEED, max=BRIDGE_MAX_SEED,
                                 step=step, socketless=True)
                    for name, default in (("value", 1), ("min", 0), ("max", 1), ("step", step))] +
                   binding("strength", "Strength", '{"kind":"canonical","key":"strength"}'),
            outputs=outputs, hidden=[io.Hidden.prompt])

    @classmethod
    def execute(cls, value=1, min=0, max=1, step=None, param_id="strength", label="Strength", source_json='{"kind":"canonical","key":"strength"}'):
        check_graph(cls)
        if step is None:
            step = 1 if cls.node_id == "VP_SliderInt" else 0.01
        schema = configured_fields(cls.node_id, {k: v for k, v in locals().items() if k != "cls"})[0][2]
        actual = normalize(schema, value)
        return io.NodeOutput(actual, int(actual)) if cls.node_id == "VP_Slider" else io.NodeOutput(actual)

    @classmethod
    def validate_inputs(cls, **kwargs):
        try:
            configured_fields(cls.node_id, kwargs)
            return True
        except BridgeError as exc:
            return str(exc)

class VPSliderFloat(VPSlider):
    node_id = "VP_SliderFloat"


class VPSliderInt(VPSlider):
    node_id = "VP_SliderInt"


class VPBool(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(node_id="VP_Bool", display_name="PS Bool", category=NODE_CATEGORY,
            inputs=[io.Boolean.Input("value", default=False),
                    *binding("enabled", "Enabled", '{"kind":"parameter","key":"enabled"}')],
            outputs=[io.Boolean.Output("value")], hidden=[io.Hidden.prompt])

    @classmethod
    def execute(cls, value=False, param_id="enabled", label="Enabled", source_json='{"kind":"parameter","key":"enabled"}'):
        check_graph(cls)
        configured_fields("VP_Bool", dict(value=value, param_id=param_id, label=label, source_json=source_json))
        return io.NodeOutput(value)


class VPResolution(io.ComfyNode):
    node_id = "VP_Resolution"
    defaults = (1024, 2048, 4096)

    @classmethod
    def define_schema(cls):
        integer = cls.node_id == "VP_Resolution"
        output = io.Int if integer else io.String
        bounds = {"min": -BRIDGE_MAX_SEED, "max": BRIDGE_MAX_SEED} if integer else {}
        return io.Schema(node_id=cls.node_id, display_name="PS Resolution", category=NODE_CATEGORY,
            inputs=[io.Combo.Input("value", options=list(RESOLUTION_TIERS), default="1k", socketless=True),
                    *[output.Input(f"value_{tier}", default=mapped, socketless=True, **bounds)
                      for tier, mapped in zip(RESOLUTION_TIERS, cls.defaults)]],
            outputs=[output.Output("value")], hidden=[io.Hidden.prompt])

    @classmethod
    def resolve(cls, value, value_1k, value_2k, value_4k):
        check_graph(cls)
        inputs = dict(value=value, value_1k=value_1k, value_2k=value_2k, value_4k=value_4k)
        configured_fields(cls.node_id, inputs)
        return io.NodeOutput(inputs[f"value_{value}"])

    @classmethod
    def execute(cls, value="1k", value_1k=1024, value_2k=2048, value_4k=4096):
        return cls.resolve(value, value_1k, value_2k, value_4k)


class VPResolutionString(VPResolution):
    node_id = "VP_ResolutionString"
    defaults = RESOLUTION_TIERS

    @classmethod
    def execute(cls, value="1k", value_1k="1k", value_2k="2k", value_4k="4k"):
        return cls.resolve(value, value_1k, value_2k, value_4k)


class VPPrompt(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(node_id="VP_Prompt", display_name="PS Prompt", category=NODE_CATEGORY,
            inputs=[text("text", multiline=True, dynamic_prompts=False),
                    *binding("prompt", "Prompt", '{"kind":"canonical","key":"prompt"}')],
            outputs=[io.String.Output("text")], hidden=[io.Hidden.prompt])

    @classmethod
    def execute(cls, text="", param_id="prompt", label="Prompt", source_json='{"kind":"canonical","key":"prompt"}'):
        check_graph(cls)
        configured_fields("VP_Prompt", dict(text=text, param_id=param_id, label=label, source_json=source_json))
        return io.NodeOutput(text)

class VPBatch(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(node_id="VP_Batch", display_name="PS Batch", category=NODE_CATEGORY,
            inputs=[io.Int.Input("value", default=1, min=1, max=4, step=1, socketless=True)],
            outputs=[io.Int.Output("count")], hidden=[io.Hidden.prompt])

    @classmethod
    def validate_inputs(cls, value):
        return True if type(value) is int and 1 <= value <= 4 else "PS Batch requires an integer from 1 to 4"

    @classmethod
    def execute(cls, value=1):
        check_graph(cls)
        require(type(value) is int and 1 <= value <= 4, "PARAMETER_INVALID", "Batch must be an integer from 1 to 4")
        return io.NodeOutput(value)
