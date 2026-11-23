import io
import unittest
from PIL import Image
from fastapi.testclient import TestClient
from dermfm.preview import generate_model_input_preview
from dermfm.service import InferenceService
from inference_app import create_app
from inference_fixtures import factory, image_bytes, setup_service_fixture


def make_test_image(width: int, height: int, color=(120, 180, 240)) -> Image.Image:
    return Image.new("RGB", (width, height), color=color)


def make_test_image_bytes(width: int, height: int, color=(120, 180, 240)) -> bytes:
    img = make_test_image(width, height, color)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


class ModelInputPreviewTests(unittest.TestCase):
    def test_square_image_preview_retains_100_percent(self):
        img = make_test_image(300, 300)
        res = generate_model_input_preview(img)
        self.assertEqual(res["status"], "ok")
        self.assertEqual(res["width"], 224)
        self.assertEqual(res["height"], 224)
        self.assertEqual(res["source_width"], 300)
        self.assertEqual(res["source_height"], 300)
        self.assertEqual(res["aspect_ratio"], 1.0)
        self.assertEqual(res["retained_percentage"], 100.0)
        self.assertEqual(res["clipped_percentage"], 0.0)
        self.assertEqual(res["clipped_orientation"], "none")
        self.assertEqual(res["crop_geometry"], {"x": 0, "y": 0, "w": 300, "h": 300})
        self.assertTrue(res["image_data"].startswith("data:image/png;base64,"))
        self.assertEqual(len(res["tensor_hash"]), 64)

    def test_wide_image_preview_computes_horizontal_clipping(self):
        img = make_test_image(600, 300)
        res = generate_model_input_preview(img)
        self.assertEqual(res["status"], "ok")
        self.assertEqual(res["source_width"], 600)
        self.assertEqual(res["source_height"], 300)
        self.assertEqual(res["aspect_ratio"], 2.0)
        self.assertEqual(res["retained_percentage"], 50.0)
        self.assertEqual(res["clipped_percentage"], 50.0)
        self.assertEqual(res["clipped_orientation"], "horizontal")
        self.assertEqual(res["crop_geometry"], {"x": 150, "y": 0, "w": 300, "h": 300})

    def test_tall_image_preview_computes_vertical_clipping(self):
        img = make_test_image(200, 400)
        res = generate_model_input_preview(img)
        self.assertEqual(res["status"], "ok")
        self.assertEqual(res["source_width"], 200)
        self.assertEqual(res["source_height"], 400)
        self.assertEqual(res["aspect_ratio"], 0.5)
        self.assertEqual(res["retained_percentage"], 50.0)
        self.assertEqual(res["clipped_percentage"], 50.0)
        self.assertEqual(res["clipped_orientation"], "vertical")
        self.assertEqual(res["crop_geometry"], {"x": 0, "y": 100, "w": 200, "h": 200})


class PreviewApiTests(unittest.TestCase):
    def setUp(self):
        setup_service_fixture(self)

    def test_api_preview_endpoint_success(self):
        service = InferenceService(self.settings, factory)
        with TestClient(create_app(lambda: service)) as client:
            img_data = make_test_image_bytes(500, 250)
            response = client.post("/api/v1/preview", files={"image": ("lesion.png", img_data, "image/png")})
            self.assertEqual(response.status_code, 200, response.text)
            data = response.json()
            self.assertEqual(data["status"], "ok")
            self.assertEqual(data["width"], 224)
            self.assertEqual(data["height"], 224)
            self.assertEqual(data["source_width"], 500)
            self.assertEqual(data["source_height"], 250)
            self.assertEqual(data["clipped_orientation"], "horizontal")
            self.assertEqual(data["retained_percentage"], 50.0)
            self.assertTrue(data["image_data"].startswith("data:image/png;base64,"))

    def test_api_preview_invalid_file(self):
        service = InferenceService(self.settings, factory)
        with TestClient(create_app(lambda: service)) as client:
            response = client.post("/api/v1/preview", files={"image": ("corrupt.png", b"not-an-image", "image/png")})
            self.assertEqual(response.status_code, 422)
