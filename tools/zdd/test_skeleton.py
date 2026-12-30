"""The skeleton a character gets: its own joints, but the bag's bone stays at the game's place (the strap's ends hang on it).

    python -I test_skeleton.py
"""
import json
import os
import sys
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import skeleton  # noqa: E402
import writer  # noqa: E402

DATA = os.path.join(HERE, "..", "..", "importer", "data")


class OwnRest(unittest.TestCase):
    def moved(self, kind):
        """The rest a character gets whose joints all lie 5 cm lower and 2 cm further back than the game's."""
        path = os.path.join(DATA, f"skeleton_{kind}.json")
        with open(path, encoding="utf-8") as f:
            bones = json.load(f)["bones"]
        rest = writer.game_rest(path)
        names = [b["n"] for b in bones]

        class Glb:
            def __init__(self, _): pass
            def skinned_primitives(self): return [(None, None, {"joints": range(len(names))})]
            def node_name(self, j): return names[j]

            def world_matrix(self, j):
                m = list(rest[names[j]])
                m[13] -= .05
                m[14] -= .02
                return m

        with mock.patch.object(writer, "Glb", Glb):
            return rest, skeleton.own_rest("", rest, bones)

    def test_bag_bone_stays(self):
        for kind in ("male", "female"):
            rest, own = self.moved(kind)
            for name in ("PH_DufflePlayer_SM", "PH_DufflePlayer", "SKEL_ROOT", "SKEL_Pelvis"):
                self.assertEqual(list(own[name]), list(rest[name]), (kind, name))

    def test_other_bones_follow_the_character(self):
        for kind in ("male", "female"):
            rest, own = self.moved(kind)
            for name in ("SKEL_Spine0", "SKEL_Head", "SKEL_L_Hand", "PH_BackpackPlayer"):
                self.assertAlmostEqual(own[name][13], rest[name][13] - .05, 6, (kind, name))


if __name__ == "__main__":
    unittest.main()
