# Exploitation et securite

Ce document liste les points a configurer avant d'utiliser Foundation Core dans un vrai produit.

## Secrets

`ENCRYPTION_KEY_HEX` doit etre une cle de 32 octets encodee en hexadecimal, soit 64 caracteres hexadecimaux.

Cette cle chiffre :

- les access tokens OAuth ;
- les refresh tokens OAuth ;
- les secrets TOTP.

Si cette cle est perdue, les secrets chiffres existants ne pourront plus etre lus.

## Sessions

Les tokens de session ne sont jamais stockes en clair.

Flux :

1. Foundation Core genere un token aleatoire.
2. Le token clair est retourne au client une seule fois.
3. Le hash SHA-256 du token est stocke en base.
4. Les requetes suivantes envoient `Authorization: Bearer <token>`.
5. Foundation Core hash le token recu et cherche la session associee.

## Mots de passe

Les mots de passe sont hashes avec Argon2id.

Le code applicatif ne doit jamais manipuler les hashes directement. Il doit passer par `AuthenticationService`.

## SQLite MVP

SQLite est configure avec :

- WAL active ;
- foreign keys activees ;
- index sur emails, sessions, evenements et connexions OAuth.

En production, gardez le fichier SQLite sur un disque persistant et sauvegarde.

## Audit

Les services publient des evenements via une interface unique.

Les evenements sont utiles pour :

- audit ;
- analytics ;
- monitoring ;
- debugging.

Ils ne doivent pas etre utilises comme source unique de reconstruction de l'etat metier.

## HTTPS

En production, Foundation Core doit etre expose uniquement derriere HTTPS.

Les tokens bearer ne doivent pas circuler en clair.

## CORS et cookies

Le MVP ne configure pas CORS ni cookies HTTP-only par defaut.

Deux strategies sont possibles :

- bearer token gere par le client ;
- cookie HTTP-only gere par une couche API superieure.

Pour une application web publique, privilegiez HTTPS, cookies `HttpOnly`, `Secure`, `SameSite=Lax` ou `SameSite=Strict`, et protection CSRF si necessaire.

## Migration vers un autre moteur

La persistance est abstraite par interfaces.

Pour ajouter PostgreSQL :

1. Creer `src/infrastructure/postgres`.
2. Implementer les repositories existants.
3. Fournir un adapter `DataStore` PostgreSQL compatible avec `foundry-data`.
4. Garder les services inchanges.

Pour ajouter MongoDB :

1. Creer `src/infrastructure/mongo`.
2. Mapper les documents vers les types du domaine.
3. Implementer les memes interfaces.
4. Garder les controllers et services inchanges.
