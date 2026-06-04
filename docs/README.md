# Documentation Foundry

Cet index est la porte d'entree. Les details vivent dans le package responsable.

## Guides Globaux

- [Vision](vision.md)
- [Architecture](architecture.md)
- [Getting started](getting-started.md)
- [Integration serveur](server-integration.md)
- [Operations](operations.md)
- [Chantiers production](chantiers-production-foundry.md)

## Specs Kernel

- [Platform overview](specs/00-platform-overview.md)
- [Runtime kernel](specs/01-runtime-kernel.md)
- [Module contract](specs/02-module-contract.md)
- [Action pipeline](specs/03-action-pipeline.md)
- [Policy et ACL boundary](specs/05-policy-and-acl-boundary.md)
- [Admin module cible](specs/11-admin-module.md)

## Docs Par Package

- [Client Identity](../packages/client/README.md)
- [Foundry Identity](../packages/foundry-identity/README.md)
- [Foundry Auth](../packages/foundry-auth/README.md)
- [Foundry OAuth2](../packages/foundry-oauth2/README.md)
- [Foundry Data](../packages/foundry-data/README.md)
- [Foundry Crypto](../packages/foundry-crypto/README.md)
- [Foundry Security](../packages/foundry-security/README.md)
- [Foundry Policy](../packages/foundry-policy/README.md)
- [Foundry ACL](../packages/foundry-acl/README.md)
- [Foundry Events](../packages/foundry-events/README.md)
- [Foundry Observability](../packages/foundry-observability/README.md)
- [Foundry Governance](../packages/foundry-governance/README.md)
- [Foundry Notifications](../packages/foundry-notifications/README.md)
- [Foundry Business](../packages/foundry-business/README.md)
- [Foundry Storage](../packages/foundry-storage/README.md)
- [Business Client](../packages/foundry-business-client/README.md)
- [Storage Client](../packages/foundry-storage-client/README.md)

## Regle De Rangement

Une doc reste a la racine seulement si elle explique la plateforme ou le kernel. Une doc qui explique Auth, OAuth2, Business, Storage, Notifications, Data, ACL, Policy, Events ou Observability doit vivre dans le package correspondant.
