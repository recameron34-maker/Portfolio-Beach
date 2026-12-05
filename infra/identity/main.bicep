// Portfolio Beach: the identity template (decision 0028, D14).
//
// Slice S2 of that decision writes one registration and nothing more, to prove that the Microsoft
// Graph extension restores and compiles with the pinned Bicep. Slice S33 writes the two
// registrations in full: the scope, the roles, the claims and the web client.
//
// It declares no secret and no certificate, asks Microsoft Graph for no permission, and holds no
// tenant id: the tenant is the one the person deploying it is signed in to.
extension microsoftGraphV1

@description('The name of this installation of Portfolio Beach: a short word, part of every resource name.')
@minLength(2)
@maxLength(12)
param installation string

resource api 'Microsoft.Graph/applications@v1.0' = {
  uniqueName: 'portfolio-beach-${installation}-api'
  displayName: 'Portfolio Beach (${installation})'
  signInAudience: 'AzureADMyOrg'
}

output apiClientId string = api.appId
