@description('Name of the App Configuration store to create.')
param name string

@description('Azure region for the App Configuration store.')
param location string = resourceGroup().location

@description('SKU tier for the App Configuration instance.')
@allowed([
  'Free'
  'Standard'
])
param skuName string = 'Standard'

@description('Tags to apply to the App Configuration resource.')
param tags object = {}

@description('Optional principal object ID to grant App Configuration Data Reader access.')
param readerPrincipalId string = ''

@description('Principal type for the optional reader assignment.')
@allowed([
  'User'
  'Group'
  'ServicePrincipal'
  'Application'
])
param readerPrincipalType string = 'ServicePrincipal'

var readerRoleDefinitionId = subscriptionResourceId(
  'Microsoft.Authorization/roleDefinitions',
  '516239f1-63e1-4d78-a4de-a74fb236a071'
)

resource appConfig 'Microsoft.AppConfiguration/configurationStores@2023-03-01' = {
  name: name
  location: location
  sku: {
    name: skuName
  }
  identity: {
    type: 'SystemAssigned'
  }
  tags: tags
}

resource dataPlaneReader 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (!empty(readerPrincipalId)) {
  name: guid(appConfig.id, readerPrincipalId, 'reader')
  scope: appConfig
  properties: {
    principalId: readerPrincipalId
    roleDefinitionId: readerRoleDefinitionId
    principalType: readerPrincipalType
  }
}

output endpoint string = appConfig.properties.endpoint
output identityPrincipalId string = appConfig.identity.principalId
