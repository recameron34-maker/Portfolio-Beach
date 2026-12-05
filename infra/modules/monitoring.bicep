// The log workspace. Slice S2 of decision 0028 writes only this much, to prove the toolchain on a
// module; slice S30 adds application insights and the two alerts.
@description('The name of this installation of Portfolio Beach.')
param installation string

@description('The Azure region.')
param location string

resource workspace 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: 'log-pb-${installation}'
  location: location
  properties: {
    retentionInDays: 30
    sku: {
      name: 'PerGB2018'
    }
  }
}

output workspaceId string = workspace.id
