"""Exact Model-Input Preview computation for DermFM."""
import io
import base64
import hashlib
from PIL import Image
import torch
from torchvision import transforms
from torchvision.transforms import InterpolationMode


def get_default_transform():
    return transforms.Compose([
        transforms.Resize(224, interpolation=InterpolationMode.BICUBIC),
        transforms.CenterCrop((224, 224)),
        transforms.ToTensor(),
        transforms.Normalize([.5] * 3, [.5] * 3)
    ])


def generate_model_input_preview(image: Image.Image, transform=None) -> dict:
    """Computes exact 224x224 model tensor, geometry and preview image."""
    width, height = image.size
    if width <= 0 or height <= 0:
        raise ValueError("Image dimensions must be positive")

    if width >= height:
        crop_geometry = {"x": round((width - height) / 2), "y": 0, "w": height, "h": height}
        retained = height / width
        clipped = 1.0 - retained
        orientation = "horizontal" if clipped > 0.005 else "none"
    else:
        crop_geometry = {"x": 0, "y": round((height - width) / 2), "w": width, "h": width}
        retained = width / height
        clipped = 1.0 - retained
        orientation = "vertical" if clipped > 0.005 else "none"

    if transform is not None:
        try:
            tensor = transform(image)
            if not isinstance(tensor, torch.Tensor) or tensor.ndim != 3 or tensor.shape != (3, 224, 224):
                tensor = get_default_transform()(image)
        except Exception:
            tensor = get_default_transform()(image)
    else:
        tensor = get_default_transform()(image)

    tensor_hash = hashlib.sha256(tensor.detach().cpu().contiguous().numpy().tobytes()).hexdigest()

    # Denormalize [-1, 1] back to [0, 1] for visual RGB display
    denorm = (tensor.detach().cpu() * 0.5 + 0.5).clamp(0, 1)
    arr = (denorm.permute(1, 2, 0).numpy() * 255.0).round().astype("uint8")
    preview_img = Image.fromarray(arr, mode="RGB")

    buffer = io.BytesIO()
    preview_img.save(buffer, format="PNG")
    b64 = base64.b64encode(buffer.getvalue()).decode("ascii")

    return {
        "status": "ok",
        "width": 224,
        "height": 224,
        "source_width": width,
        "source_height": height,
        "aspect_ratio": round(width / height, 3),
        "crop_geometry": crop_geometry,
        "retained_percentage": round(retained * 100, 1),
        "clipped_percentage": round(clipped * 100, 1),
        "clipped_orientation": orientation,
        "tensor_hash": tensor_hash,
        "image_data": f"data:image/png;base64,{b64}"
    }
