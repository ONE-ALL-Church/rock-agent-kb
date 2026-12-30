---
issue: issue/6919
state: maintainer confirmed
confidence: high
checked: '2026-09-03'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6919
- https://github.com/SparkDevNetwork/Rock/issues/6919#issuecomment-4985819602
- https://github.com/SparkDevNetwork/Rock/blob/b4aee4df15d2aacf18d7c151e5601704ead7411b/Rock/Storage/Common/AzureBlobStorageClient.cs#L31-L80
- https://github.com/SparkDevNetwork/Rock/blob/b4aee4df15d2aacf18d7c151e5601704ead7411b/Rock/Storage/Provider/AzureBlobStorage.cs#L131-L209
- https://github.com/SparkDevNetwork/Rock/commit/d66a4f492306b10c7bd71aa13d54273918c941a3
- https://github.com/SparkDevNetwork/Rock/blob/d66a4f492306b10c7bd71aa13d54273918c941a3/Rock/Storage/Common/AzureBlobStorageClient.cs#L38-L93
- https://github.com/SparkDevNetwork/Rock/blob/d66a4f492306b10c7bd71aa13d54273918c941a3/Rock.Tests/Storage/AzureBlobStorageClientRaceTests.cs#L30-L104
- https://github.com/SparkDevNetwork/Rock/commit/c2f5bb4bf37139dbfa24e01de1378cdbbe2f4ff2
- https://github.com/SparkDevNetwork/Rock/blob/c2f5bb4bf37139dbfa24e01de1378cdbbe2f4ff2/Rock/Storage/Common/AzureBlobStorageClient.cs
- https://github.com/SparkDevNetwork/Rock/blob/c2f5bb4bf37139dbfa24e01de1378cdbbe2f4ff2/Rock.Tests/Storage/AzureBlobStorageClientRaceTests.cs
applies:
- status: affected
  versions:
  - 19.2.0
  ranges: []
- status: fixed
  versions:
  - '19.4'
  ranges: []
---

Public Rock 19.2 source used a shared mutable Dictionary cache in the singleton AzureBlobStorageClient and performed an unsynchronized ContainsKey/Add sequence. A Rock maintainer added concurrent regression tests, confirmed that they reproduced the reported race, replaced the cache with ConcurrentDictionary.GetOrAdd, and closed the issue. Develop commit d66a4f492306b10c7bd71aa13d54273918c941a3 contains the original fix; commit c2f5bb4bf37139dbfa24e01de1378cdbbe2f4ff2 carries it in the hotfix-19.4 ancestry, matching the current Fixed in v19.4 label.

## Workaround

- Use a Rock build proven to contain hotfix commit c2f5bb4bf37139dbfa24e01de1378cdbbe2f4ff2, develop commit d66a4f492306b10c7bd71aa13d54273918c941a3, or an independently verified equivalent. Until upgraded, an application-pool recycle may restore service after the reported failure, but it does not remove the concurrency defect and is not a durable fix.

## How to check your own system

Determine whether the instance combines the vulnerable Azure container cache implementation with an Azure-backed binary file type.

1. **Check build ancestry.** Confirm whether the installed package contains commit d66a4f492306b10c7bd71aa13d54273918c941a3, which replaces the shared Dictionary path with ConcurrentDictionary.GetOrAdd. Affected if: The installed build uses the earlier unsynchronized container cache implementation. Not affected if: The installed build contains the fixing commit or an independently verified equivalent implementation.
2. **Check whether Azure storage is in use.** Inspect Binary File Type storage-provider configuration without saving it. Record only whether at least one relevant type uses the Azure Blob provider; do not record account names, container names, keys, or file details. Affected if: At least one active Binary File Type uses Azure Blob storage and the installed build lacks the fix. Not affected if: No Binary File Type uses Azure Blob storage, or the installed build contains the fix.
3. **Check for the bounded exception signature.** Review only a bounded count of recent exceptions matching the Azure container-cache duplicate-key signature. Do not export exception bodies, request URLs, users, file names, storage identifiers, or stack traces. Affected if: The vulnerable configuration is present and matching exceptions occur under concurrent file access. Not affected if: No matching exceptions are present in the bounded window, although absence does not prove the race cannot occur on a vulnerable build.

Limits:
- A concurrency race cannot be safely disproved by a single production observation.
- Do not load-test production storage to force reproduction; the maintainer's source regression test is the authoritative reproduction.
