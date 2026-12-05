// Binds the one values file to the identity template. Nothing is typed here: every parameter
// comes from the values.
using '../identity/main.bicep'

import { values } from './example.values.bicep'

param installation = values.installation
