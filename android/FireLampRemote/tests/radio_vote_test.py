"""Only in-memory votes. No HTTP listener or playlist files."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from radio_vote import Ballot, labels, local_address


class Vote(unittest.TestCase):
    def test_votes(self):
        items = labels(b'#EXTM3U\n#EXTINF:-1,<One>\nhttps://one.invalid/private\n'
                       b'#EXTINF:-1,Two\nhttp://two.invalid/audio')
        room = Ballot(items)
        self.assertTrue(room.vote('first', b's=1'))
        self.assertTrue(room.vote('second', b's=1'))
        self.assertTrue(room.vote('first', b's=0'))
        self.assertEqual(room.votes, {'first': 0, 'second': 1})
        self.assertNotIn(b'invalid', room.page('first'))
        self.assertIn(b'&lt;One&gt;', room.page('first'))
        self.assertNotIn(b'<One>', room.page('first'))
        for bad in (b's=2', b's=-1', b's=1&x=1'):
            self.assertFalse(room.vote('second', bad))

    def test_limit(self):
        room = Ballot(['one', 'two'])
        for i in range(128):
            self.assertTrue(room.vote(str(i), b's=1'))
        self.assertFalse(room.vote('extra', b's=1'))
        self.assertTrue(room.vote('1', b's=0'))
        for ip in ('0.0.0.0', '8.8.8.8', 'example.org'):
            with self.assertRaises(ValueError):
                local_address(ip)
        self.assertEqual(local_address('192.168.0.9'), '192.168.0.9')
        with self.assertRaises(ValueError):
            labels(b'#EXTINF:-1,One\nfile:///etc/test')


if __name__ == '__main__':
    unittest.main()
