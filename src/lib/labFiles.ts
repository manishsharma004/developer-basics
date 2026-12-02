import fakeComposeScript from '../lessons/containerization/programs/fake-compose.sh?raw'
import fakeKubectlScript from '../lessons/containerization/programs/fake-kubectl.sh?raw'
import labDockerfile from '../lessons/containerization/programs/lab/Dockerfile?raw'
import labPackageJson from '../lessons/containerization/programs/lab/package.json?raw'
import labReadme from '../lessons/containerization/programs/lab/README.md?raw'
import labAppJs from '../lessons/containerization/programs/lab/src/app.js?raw'

/** Guest paths served over the kernel's 9p host mounts. */
export const LAB_HOME = '/home/lab'

export const labMounts = {
  '/opt/lab': {
    'kubectl.sh': fakeKubectlScript,
    'compose.sh': fakeComposeScript,
    sample: {
      Dockerfile: labDockerfile,
      'package.json': labPackageJson,
      'README.md': labReadme,
      src: { 'app.js': labAppJs },
    },
  },
}

/** Guest setup is buildLabSetupScript(). The base shell stays small; extra packages are opt-in. */
