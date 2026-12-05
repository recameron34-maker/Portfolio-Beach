// Binds the one values file to the main template. Nothing is typed here: every parameter comes
// from the values.
using '../main.bicep'

import { values } from './example.values.bicep'

param installation = values.installation
param location = values.location
