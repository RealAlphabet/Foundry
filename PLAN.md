# Plan De Nettoyage Architecture Foundry

## Objectif

Nettoyer le kernel Core, supprimer les routes admin hardcodees des modules, et rendre l'usage des policies, ACL, checks, hooks, outbox et observability plus homogene.

## Priorites

1. Nettoyer `src/` pour ne garder dans Core que kernel/runtime/actions/events basiques/error middleware/types communs.
2. Supprimer toute route admin hardcodee des modules existants.
3. Standardiser les options d'actions par module : `policies`, `acl`, `checks`, `hooks`.
4. Verifier que les mutations importantes passent par events/outbox quand le module le supporte.
5. Verifier que health/diagnostics passent par le runtime, pas par des routes locales de module.

## Regles

- Core ne connait pas Auth, OAuth2, Business, Storage ou Identity.
- Les modules peuvent exposer des routes utilisateur optionnelles.
- Les modules ne doivent pas exposer de routes admin.
- Les futures routes admin seront generees par `foundry-admin` depuis des descriptors declares par les modules.
- Les actions sensibles doivent passer par `ActionPipeline`.

## Validation

- `rg` ne doit trouver aucun dossier supprime encore reference.
- `npm.cmd run typecheck`
- `npm.cmd test`

