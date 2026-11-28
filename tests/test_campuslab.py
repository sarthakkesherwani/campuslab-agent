from io import BytesIO
import json
import unittest
from unittest.mock import patch

import campuslab


def request_for(name):
    return campuslab.LicenseRequest.parse(campuslab.DATA["scenarios"][name]["request"])


def function_call(name, **arguments):
    return {"function": {"name": name, "arguments": arguments}}


class CampusLabTests(unittest.TestCase):
    def test_offline_scenarios(self):
        for name, scenario in campuslab.DATA["scenarios"].items():
            with self.subTest(name=name):
                report = campuslab.run_offline(request_for(name))
                self.assertEqual(report["status"], scenario["expected"])
                self.assertEqual(report["trace"][-1]["tool"], "finish_review")
                self.assertTrue(report["evidence"])

    def test_budget_uses_canonical_cart(self):
        report = campuslab.run_offline(request_for("developer-tools"))
        self.assertEqual(report["budget"]["total_inr"], 2400)
        self.assertEqual(report["budget"]["remaining_inr"], 600)
        self.assertEqual([line["quantity"] for line in report["budget"]["lines"]], [2, 2])

    def test_unknown_plan_never_yields_a_partial_price(self):
        report = campuslab.run_offline(request_for("unknown-plan"))
        self.assertIsNone(report["budget"])
        self.assertFalse(any(step["tool"] == "check_budget" for step in report["trace"]))

    def test_cloud_plan_requires_retrieved_policy_and_human_signoff(self):
        report = campuslab.run_offline(request_for("cloud-data-review"))
        self.assertIn("LAB-03", {doc["id"] for doc in report["evidence"]})
        self.assertIn("Data steward sign-off", report["reasons"][0])

    def test_budget_is_inclusive_and_booleans_are_invalid_quantities(self):
        data = {"purpose": "Build a test rig.", "budget_inr": 750, "items": {"IDE-EDU": 1}}
        self.assertEqual(campuslab.run_offline(campuslab.LicenseRequest.parse(data))["status"],
                         "ready_for_review")
        data["items"]["IDE-EDU"] = True
        with self.assertRaises(ValueError):
            campuslab.LicenseRequest.parse(data)

    def test_ollama_round_trip_recovers_from_early_finish_and_price_override(self):
        turns = [
            [function_call("finish_review"), function_call("check_budget", total_inr=1)],
            [function_call("lookup_license", sku="IDE-EDU"),
             function_call("lookup_license", sku="DOCS-EDU"),
             function_call("read_policy", topic="budget"),
             function_call("read_policy", topic="approval"),
             function_call("read_policy", topic="availability")],
            [function_call("check_budget"), function_call("finish_review")],
        ]
        requests = []

        def simulate_endpoint(request, timeout):
            self.assertEqual(request.full_url, "http://127.0.0.1:11434/api/chat")
            self.assertGreater(timeout, 0)
            payload = json.loads(request.data)
            index = len(requests)
            requests.append(payload)
            response = {"message": {"role": "assistant", "content": "",
                                    "tool_calls": turns[index]}}
            return BytesIO(json.dumps(response).encode())

        with patch("campuslab.urlopen", side_effect=simulate_endpoint):
            report = campuslab.run_ollama(request_for("developer-tools"), "test-model")

        self.assertEqual(report["status"], "ready_for_review")
        self.assertEqual(report["budget"]["total_inr"], 2400)
        self.assertEqual(len(requests), 3)
        self.assertFalse(requests[0]["stream"])
        self.assertEqual(len(requests[0]["tools"]), 4)
        messages = requests[1]["messages"]
        self.assertEqual(messages[-1]["role"], "tool")
        self.assertEqual(messages[-1]["tool_name"], "check_budget")
        self.assertIn("error", json.loads(messages[-1]["content"]))
        self.assertIn("missing", json.loads(messages[-2]["content"]))

    def test_model_cannot_skip_the_evidence_gate(self):
        response = {"role": "assistant", "content": "Approved!",
                    "tool_calls": [function_call("finish_review")]}
        with patch("campuslab.call_ollama", return_value=response) as model:
            report = campuslab.run_ollama(request_for("cloud-data-review"), "test-model")
        self.assertEqual(report["status"], "incomplete_review")
        self.assertEqual(model.call_count, campuslab.MAX_ROUNDS)
        self.assertTrue(all("error" in step["result"] for step in report["trace"]))

    def test_tool_call_budget_limits_excessive_batches(self):
        response = {"role": "assistant", "content": "",
                    "tool_calls": [function_call("lookup_license", sku="OTHER")] * 20}
        with patch("campuslab.call_ollama", return_value=response):
            report = campuslab.run_ollama(request_for("developer-tools"), "test-model")
        self.assertEqual(report["status"], "incomplete_review")
        self.assertEqual(len(report["trace"]), campuslab.MAX_CALLS)


if __name__ == "__main__":
    unittest.main()
