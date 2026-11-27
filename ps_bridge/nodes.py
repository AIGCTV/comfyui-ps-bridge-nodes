"""Registered contract-3 nodes, including the original five-port image schema."""
from .parameter_nodes import VPSeed, VPSlider, VPSliderFloat, VPSliderInt, VPPrompt, VPBatch, VPBool, VPResolution, VPResolutionString
from .media_nodes import VPImage, VPImageV2
from .output_nodes import VPSendToPS

NODE_CLASSES = [VPImageV2, VPImage, VPSeed, VPSlider, VPSliderFloat, VPSliderInt, VPPrompt, VPBatch, VPBool, VPResolution, VPResolutionString, VPSendToPS]
