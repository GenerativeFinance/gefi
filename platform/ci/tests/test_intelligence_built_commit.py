"""A run's built commit is the branch head or a merge of it, and nothing else (#1613, #1614)."""
import unittest

from intelligence.built_commit import CommitRefused, expected_sha

HEAD, MERGE, BASE, OTHER = ("a" * 40, "b" * 40, "c" * 40, "d" * 40)


class BuiltCommit(unittest.TestCase):
    def test_the_head_or_a_merge_of_it_is_accepted(self):
        self.assertEqual(expected_sha(HEAD, HEAD, None), HEAD)
        self.assertEqual(expected_sha(HEAD, MERGE, [BASE, HEAD]), MERGE)

    def test_everything_else_is_refused(self):
        for claimed, parents, reason in (
                (MERGE, None, "commit_unknown"),
                (MERGE, [], "commit_unrelated"),
                (MERGE, [HEAD], "commit_unrelated"),                # a later commit on the branch
                (MERGE, [HEAD, BASE], "commit_unrelated"),          # the base merged into the branch
                (MERGE, [BASE, OTHER], "commit_unrelated"),         # a merge of another branch
                (MERGE, [HEAD, HEAD], "commit_unrelated"),
                (MERGE, [BASE, HEAD, OTHER], "commit_unrelated"),
                (MERGE, HEAD, "commit_invalid"),
                (MERGE, [BASE, HEAD.upper()], "commit_invalid"),
                (MERGE[:9], [BASE, HEAD], "commit_invalid"),
                (HEAD + "\n", None, "commit_invalid"),
                (None, None, "commit_invalid")):
            with self.subTest(claimed=claimed, parents=parents), self.assertRaises(CommitRefused) as caught:
                expected_sha(HEAD, claimed, parents)
            self.assertEqual(caught.exception.reason, reason)


if __name__ == "__main__":
    unittest.main()
