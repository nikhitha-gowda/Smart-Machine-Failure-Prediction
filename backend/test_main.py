import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.main import app


CSV_HEADER = "type,air_temperature_k,process_temperature_k,rotational_speed_rpm,torque_nm,tool_wear_min"
VALID_CSV = (
    "tool_wear_min,type,air_temperature_k,process_temperature_k,rotational_speed_rpm,torque_nm\r\n"
    "100,M,300,310,1500,40\r\n"
    "200,L,298,308,1400,55\r\n"
)


class PredictionApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client_context = TestClient(app)
        cls.client = cls.client_context.__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.client_context.__exit__(None, None, None)

    def post_csv(self, content, content_type="text/csv"):
        return self.client.post(
            "/api/predict-csv",
            content=content,
            headers={"Content-Type": content_type},
        )

    def test_batch_csv_uses_model_and_accepts_column_order(self):
        response = self.post_csv(VALID_CSV)

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["total_machines"], 2)
        self.assertEqual(body["failures_flagged"] + body["not_flagged"], 2)
        self.assertEqual([item["row_number"] for item in body["results"]], [2, 3])
        for item in body["results"]:
            self.assertEqual(item["flag"], item["failure_score"] >= item["threshold"])
            self.assertEqual(item["readings"]["type"], "M" if item["row_number"] == 2 else "L")
            self.assertGreaterEqual(item["failure_score"], 0)
            self.assertLessEqual(item["failure_score"], 1)

    def test_unrelated_columns_are_rejected(self):
        response = self.post_csv("name,age\nmotor,4\n")

        self.assertEqual(response.status_code, 422)
        self.assertIn("Invalid file or machine data", response.json()["detail"])
        self.assertIn("Unrelated CSV columns", response.json()["detail"])

    def test_missing_columns_are_reported(self):
        response = self.post_csv("type,air_temperature_k\nM,300\n")

        self.assertEqual(response.status_code, 422)
        self.assertIn("Missing CSV columns", response.json()["detail"])

    def test_duplicate_columns_are_rejected(self):
        response = self.post_csv(f"{CSV_HEADER},type\nM,300,310,1500,40,100,M\n")

        self.assertEqual(response.status_code, 422)
        self.assertIn("Duplicate CSV columns", response.json()["detail"])

    def test_invalid_row_reports_line_and_field_without_partial_inference(self):
        invalid_csv = f"{CSV_HEADER}\nM,300,310,1500,201,100\n"
        with patch("backend.main.predict_failure") as predict_mock:
            response = self.post_csv(invalid_csv)

        self.assertEqual(response.status_code, 422)
        self.assertEqual(
            response.json()["detail"],
            "Line 2: torque_nm: Torque must be between 0 and 200 Nm.",
        )
        predict_mock.assert_not_called()

    def test_non_finite_and_temperature_order_values_are_rejected(self):
        invalid_values = (
            ("M,300,310,1500,NaN,100", "torque_nm: Torque must be a finite number."),
            ("M,300,300,1500,40,100", "process_temperature_k: Process temperature must exceed air temperature."),
        )
        for row, expected in invalid_values:
            with self.subTest(row=row):
                response = self.post_csv(f"{CSV_HEADER}\n{row}\n")
                self.assertEqual(response.status_code, 422)
                self.assertIn(expected, response.json()["detail"])

    def test_oversized_csv_is_rejected(self):
        response = self.post_csv(b"a" * (256 * 1024 + 1))

        self.assertEqual(response.status_code, 413)

    def test_more_than_500_readings_are_rejected(self):
        rows = [CSV_HEADER] + ["M,300,310,1500,40,100"] * 501
        response = self.post_csv("\n".join(rows))

        self.assertEqual(response.status_code, 422)
        self.assertIn("no more than 500", response.json()["detail"])

    def test_unsupported_content_type_is_rejected(self):
        response = self.post_csv(VALID_CSV, "application/pdf")

        self.assertEqual(response.status_code, 415)

    def test_malformed_and_non_utf8_csv_are_rejected(self):
        malformed = self.post_csv(f'{CSV_HEADER}\n"M,300,310,1500,40,100\n')
        non_utf8 = self.post_csv(b"\xff\xfe\x00")

        self.assertEqual(malformed.status_code, 422)
        self.assertIn("malformed", malformed.json()["detail"])
        self.assertEqual(non_utf8.status_code, 422)

    def test_manual_prediction_still_returns_model_decision(self):
        response = self.client.post(
            "/api/predict",
            json={
                "type": "M",
                "air_temperature_k": 300,
                "process_temperature_k": 310,
                "rotational_speed_rpm": 1500,
                "torque_nm": 40,
                "tool_wear_min": 100,
            },
        )

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertIsInstance(body["flag"], bool)
        self.assertEqual(body["flag"], body["failure_score"] >= body["threshold"])


if __name__ == "__main__":
    unittest.main()
