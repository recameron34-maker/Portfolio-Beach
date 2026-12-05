// Portfolio Beach: the main template (decision 0028, D14).
//
// Slice S2 of that decision is the toolchain spike: one resource group and one small module,
// enough to prove build, lint, build-params and snapshot at subscription scope before any real
// module is written. Slices S30 to S32 write the rest, by stage.
//
// Nothing in this repository deploys this file. It is compiled, linted and compared to a golden
// file by `pnpm check:infra`.
targetScope = 'subscription'

@description('The name of this installation of Portfolio Beach: a short word, part of every resource name.')
@minLength(2)
@maxLength(12)
param installation string

@description('The Azure region every resource is created in.')
param location string

resource group 'Microsoft.Resources/resourceGroups@2024-03-01' = {
  name: 'rg-pb-${installation}'
  location: location
}

module monitoring 'modules/monitoring.bicep' = {
  scope: group
  name: 'monitoring'
  params: {
    installation: installation
    location: location
  }
}

output resourceGroupName string = group.name
output logWorkspaceId string = monitoring.outputs.workspaceId
