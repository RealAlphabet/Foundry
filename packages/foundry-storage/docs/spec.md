# Storage Module

## Objectif

Definir un futur module storage independant du provider.

Storage doit fournir client et serveur.

Les providers peuvent etre S3-compatible, MinIO ou custom.

## Concepts

### Bucket

```ts
Bucket {
  id;
  key;
  owner?;
  visibility;
  metadata;
  createdAt;
}
```

### Object

```ts
StorageObject {
  id;
  bucketId;
  key;
  size;
  contentType?;
  checksum?;
  metadata;
  createdAt;
  deletedAt?;
}
```

### Upload session

```ts
UploadSession {
  id;
  subject;
  bucketId;
  objectKey;
  status;
  expiresAt;
  providerSession;
}
```

## Provider adapter

```ts
interface StorageProvider {
  createUpload(input): Promise<ProviderUpload>;
  completeUpload(input): Promise<ProviderObject>;
  createDownload(input): Promise<ProviderDownload>;
  deleteObject(input): Promise<void>;
}
```

Providers cibles :

- S3 ;
- MinIO ;
- local dev ;
- custom protocol.

## Actions

```txt
storage.bucket.create
storage.object.create_upload
storage.object.complete_upload
storage.object.download
storage.object.delete
storage.object.list
```

Toutes les actions storage doivent passer par action pipeline.

## Policies et ACL

Storage doit etre concu pour ACL.

Exemples :

- qui peut uploader dans un bucket ?
- qui peut lire un object ?
- quota par subject ;
- type MIME autorise ;
- taille maximale ;
- retention policy.

## Data

Storage declare ses entites via `foundry-data`.

Les bytes ne sont pas stockes dans Foundry Data.

Foundry Data stocke metadata et references provider.

## Client SDK

Le client storage doit gerer :

- demander une upload session ;
- uploader via provider ou endpoint custom ;
- completer l'upload ;
- demander une download URL/token.

## Migration

Ne pas implementer Storage avant :

- data layer spec stabilisee ;
- action pipeline stabilisee ;
- policy/ACL boundary stabilisee.
