import unittest

from mcp_client import ProbeError, rpc_result


class McpProtocolTests(unittest.TestCase):
    def test_reply_must_match_requested_id_and_protocol(self):
        success = {"jsonrpc": "2.0", "id": 1, "result": {"tools": []}}
        self.assertEqual(rpc_result(success, 1), {"tools": []})
        for invalid in (None, [], {**success, "id": True}, {**success, "id": 2},
                        {**success, "jsonrpc": "1.0"}, {**success, "result": []},
                        {**success, "error": {"code": -32001}}):
            with self.subTest(response=invalid), self.assertRaises(ProbeError):
                rpc_result(invalid, 1)
