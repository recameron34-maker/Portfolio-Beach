// The one file a person edits for an installation (decision 0028, D14).
//
// Copy it to <installation>.values.bicep in this folder (git ignores every file here that does not
// begin with "example.") and change the values. Both parameter files import it, so the main
// template and the identity template can never be given different values.
//
// It holds nothing secret: no password, no key, no tenant id and no subscription id. The values
// below are placeholders and name nothing real.
@export()
@description('The values of one installation.')
var values = {
  // A short word that names this installation; it becomes part of every resource name.
  installation: 'example'
  // The Azure region. This placeholder is not one: put the firm's region here.
  location: 'example-region'
}
