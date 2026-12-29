import tempfile
import unittest

from fastapi.testclient import TestClient

from ihateparking.dashboard import DashboardSession, app


class DashboardSessionTests(unittest.TestCase):
    def test_default_tick_loop_continues_without_forced_contacts(self):
        with tempfile.TemporaryDirectory() as tmp:
            session = DashboardSession(tmp)
            session.reset(seed=100, kind="perpendicular_reverse", dynamic_actor_count=0)
            states = [session.tick(.1) for _ in range(24)]
            self.assertEqual(states[-1]["snapshot"]["frame"], 24)
            self.assertEqual(states[-1]["snapshot"]["state"]["collisions"], 0)

    def test_infinite_numbers_are_a_request_error_not_a_crash(self):
        client = TestClient(app, raise_server_exceptions=False)
        for value in ("1e999", "NaN"):
            response = client.post("/api/step", content=f'{{"speed_mps": {value}}}',
                                   headers={"Content-Type": "application/json"})
            self.assertEqual(response.status_code, 422)
            self.assertEqual(response.json()["detail"][0]["loc"], ["body", "speed_mps"])


if __name__ == "__main__":
    unittest.main()
