import unittest
from unittest.mock import patch
import subprocess
import doctor

class DoctorTests(unittest.TestCase):
    @patch('doctor.shutil.which', return_value=None)
    def test_missing(self, _):
        self.assertEqual(doctor.probe('git')['status'], 'missing')
    @patch('doctor.shutil.which', return_value='/bin/git')
    @patch('doctor.subprocess.run')
    def test_ready(self, run, _):
        run.return_value.returncode = 0
        self.assertEqual(doctor.probe('git')['status'], 'ready')
        self.assertEqual(run.call_args.args[0], ['/bin/git', '--version'])
    @patch('doctor.shutil.which', return_value='/bin/git')
    @patch('doctor.subprocess.run', side_effect=subprocess.TimeoutExpired('git', 10))
    def test_timeout(self, *_):
        self.assertEqual(doctor.probe('git')['status'], 'failed')
    @patch('doctor.shutil.which', return_value='/bin/git')
    @patch('doctor.subprocess.run')
    def test_failure(self, run, _):
        run.return_value.returncode = 1
        self.assertEqual(doctor.probe('git')['status'], 'failed')
