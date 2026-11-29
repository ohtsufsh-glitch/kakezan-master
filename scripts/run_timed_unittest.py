#!/usr/bin/env python3
"""Run unittest with flushed test boundaries and monotonic durations for CI."""
import sys
import time
import unittest


class TimedResult(unittest.TextTestResult):
    def startTest(self, test):
        self.started = time.monotonic()
        self.stream.writeln(f"START {test.id()}")
        self.stream.flush()
        super().startTest(test)

    def stopTest(self, test):
        super().stopTest(test)
        self.stream.writeln(f"END {test.id()} {time.monotonic() - self.started:.3f}s")
        self.stream.flush()


if __name__ == '__main__':
    unittest.main(module=None, testRunner=unittest.TextTestRunner(
        stream=sys.stderr, verbosity=2, resultclass=TimedResult))
