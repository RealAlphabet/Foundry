# Vision

Foundry doit permettre de demarrer un futur produit avec des briques production-ready plutot qu'un amas de plomberie reecrite a chaque projet.

Le but n'est pas de creer une application metier. Foundry fournit des primitives reutilisables :

- identifier un acteur ;
- authentifier et emettre une session ;
- executer une action securisee ;
- evaluer policies et ACL ;
- persister des donnees via des repositories abstraits ;
- emettre des evenements et une outbox ;
- observer le runtime ;
- modeliser valeur, possession, droits et stockage.

## Direction

Core reste petit. Les domaines vivent dans des modules autonomes. Les integrations concretes, comme OAuth2, S3 compatible, SQLite ou futurs providers paiement, sont des adapters ou extensions.

Cette separation doit permettre d'ajouter demain :

- `foundry-admin`
- `foundry-forms`
- `foundry-surveys`
- `foundry-storage`
- nouveaux providers Auth/OAuth2
- nouveaux adapters Data

sans modifier le kernel.
