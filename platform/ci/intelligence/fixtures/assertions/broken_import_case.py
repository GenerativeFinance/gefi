"""#1610 fixture: a test module that fails to import (unittest reports unittest.loader._FailedTest)."""
import missing_module_for_shapes_case  # noqa: F401
