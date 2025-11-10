@description('Name of the Azure Function App to create or update.')
param name string

@description('Azure region for the Function App resources.')
param location string = resourceGroup().location

@description('Storage account backing the Function App. If empty, this template will create one using the provided name.')
param storageAccountName string

@description('Tags to apply to the Function App, plan, and storage account.')
param tags object = {}

@description('Whether to enable a system-assigned managed identity on the Function App.')
param enableManagedIdentity bool = true

@description('App Service plan name. Defaults to "<name>-plan" when not supplied.')
param planName string = format('{0}-plan', name)

var normalizedStorageAccountName = toLower(storageAccountName)
var contentShareName = toLower(replace(name, '-', ''))

resource storage 'Microsoft.Storage/storageAccounts@2022-09-01' = {
  name: normalizedStorageAccountName
  location: location
  sku: {
    name: 'Standard_LRS'
  }
  kind: 'StorageV2'
  tags: tags
}

resource fileService 'Microsoft.Storage/storageAccounts/fileServices@2022-09-01' = {
  name: '${storage.name}/default'
  dependsOn: [
    storage
  ]
}

resource contentShare 'Microsoft.Storage/storageAccounts/fileServices/shares@2022-09-01' = {
  name: '${storage.name}/default/${take(contentShareName, 60)}'
  properties: {
    shareQuota: 1
  }
  dependsOn: [
    fileService
  ]
}

resource plan 'Microsoft.Web/serverfarms@2022-03-01' = {
  name: planName
  location: location
  sku: {
    name: 'Y1'
    tier: 'Dynamic'
  }
  kind: 'functionapp'
  properties: {
    reserved: false
  }
  tags: tags
}

resource site 'Microsoft.Web/sites@2022-03-01' = {
  name: name
  location: location
  kind: 'functionapp'
  tags: tags
  identity: enableManagedIdentity ? {
    type: 'SystemAssigned'
  } : null
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    reserved: false
    siteConfig: {
      appSettings: [
        {
          name: 'FUNCTIONS_WORKER_RUNTIME'
          value: 'node'
        }
        {
          name: 'FUNCTIONS_EXTENSION_VERSION'
          value: '~4'
        }
        {
          name: 'WEBSITE_NODE_DEFAULT_VERSION'
          value: '~22'
        }
        {
          name: 'WEBSITE_RUN_FROM_PACKAGE'
          value: '1'
        }
        {
          name: 'AzureWebJobsStorage'
          value: format(
            'DefaultEndpointsProtocol=https;AccountName={0};AccountKey={1};EndpointSuffix={2}',
            storage.name,
            listKeys(storage.id, '2022-09-01').keys[0].value,
            environment().suffixes.storage
          )
        }
        {
          name: 'WEBSITE_CONTENTAZUREFILECONNECTIONSTRING'
          value: format(
            'DefaultEndpointsProtocol=https;AccountName={0};AccountKey={1};EndpointSuffix={2}',
            storage.name,
            listKeys(storage.id, '2022-09-01').keys[0].value,
            environment().suffixes.storage
          )
        }
        {
          name: 'WEBSITE_CONTENTSHARE'
          value: take(contentShareName, 60)
        }
      ]
    }
  }
  dependsOn: [
    storage
    contentShare
  ]
}

output functionAppName string = site.name
output storageAccountName string = storage.name
output principalId string = enableManagedIdentity ? site.identity.principalId : ''
output planId string = plan.id
