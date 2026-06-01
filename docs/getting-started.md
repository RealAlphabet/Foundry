# Utiliser Foundation Core dans un projet

Ce guide explique comment ajouter Foundation Core a un nouveau produit.

Foundation Core peut etre utilise de deux manieres :

- comme service d'identite separe, expose via HTTP ;
- comme module embarque dans une API Express existante.

Le mode recommande pour commencer est le service separe. Il isole l'identite, les sessions, OAuth, TOTP et l'audit du code metier de votre produit.

## Prerequis

- Node.js 20 ou plus recent
- TypeScript
- SQLite pour le MVP
- une cle AES-256-GCM de 32 octets pour chiffrer les secrets OAuth et TOTP

Generation d'une cle locale :

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## Installation locale pendant le developpement

Tant que Foundation Core n'est pas publie comme package npm, un projet peut le consommer avec une dependance locale :

```json
{
  "dependencies": {
    "foundation-core": "file:../Foundation-Core",
    "@foundation/client": "file:../Foundation-Core/packages/client",
    "@foundation/vue": "file:../Foundation-Core/packages/vue"
  }
}
```

Adaptez le chemin `file:` a l'emplacement reel du depot.

## Lancer Foundation Core comme service

Dans le dossier Foundation Core :

```bash
npm install
npm run typecheck
npm run dev
```

Variables d'environnement minimales :

```bash
PORT=3000
DATABASE_PATH=foundation.sqlite
ENCRYPTION_KEY_HEX=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
```

La route de verification est :

```txt
GET http://localhost:3000/health
```

## Configuration OAuth

Google :

```bash
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
```

Discord :

```bash
DISCORD_CLIENT_ID=...
DISCORD_CLIENT_SECRET=...
```

Les providers non configures ne sont pas enregistres dans le registry OAuth.

## Premier parcours complet

1. Demarrer Foundation Core.
2. Creer un utilisateur avec `POST /auth/register` ou `client.auth.register(...)`.
3. Stocker le `token` retourne cote application.
4. Envoyer ce token dans `Authorization: Bearer <token>` pour les routes protegees.
5. Utiliser `GET /auth/me` ou `client.auth.me()` pour recuperer l'utilisateur courant.
6. Utiliser `GET /sessions` pour afficher les sessions actives.
7. Utiliser `DELETE /sessions/:id` pour revoquer une session.

## Responsabilites du projet consommateur

Foundation Core fournit :

- creation et lecture utilisateur ;
- login, logout et sessions ;
- hash Argon2id des mots de passe ;
- stockage uniquement du hash des tokens de session ;
- OAuth Google et Discord par strategy ;
- chiffrement AES-256-GCM des tokens OAuth ;
- TOTP ;
- evenements persistants.

Le projet consommateur garde la responsabilite de :

- choisir ou stocker le token cote client ;
- configurer HTTPS en production ;
- definir ses propres permissions metier ;
- connecter les notifications a un vrai transport email, webhook ou in-app ;
- decider si Foundation Core est deploye separement ou embarque.

## Structure conseillee dans un produit

```txt
my-product/
  apps/
    api/
    web/
  packages/
    domain/
  .env
```

L'API produit appelle Foundation Core pour l'identite et garde sa propre logique metier separee.

Le frontend utilise `@foundation/client` pour eviter de manipuler manuellement les routes d'authentification.
