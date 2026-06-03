# Passkeys

Les passkeys doivent etre integrees comme une methode de connexion forte et ergonomique.

## Regle d'activation

Pour ajouter une passkey, l'utilisateur doit :

1. etre connecte ;
2. avoir TOTP active ;
3. completer un challenge TOTP recent.

Cela evite qu'une passkey soit ajoutee sur un compte qui n'a pas encore etabli de facteur racine.

## Login passkey

Une passkey est suffisante comme login complet.

Le front doit pouvoir proposer deux experiences :

- declenchement automatique si le navigateur supporte les credentials conditionnels ;
- bouton explicite "Se connecter avec une passkey".

Exemple cible cote SDK :

```ts
const started = await client.auth.startPasskeyLogin();
const challenge = started.status === "challenge_required"
  ? started.challenges.find((item) => item.type === "passkey")
  : null;

const credential = await navigator.credentials.get({
  publicKey: {
    challenge: decodeChallenge(challenge.payload.challenge)
  }
});

await client.auth.completePasskeyLogin({
  flowId: started.flowId,
  credentialId: credential.id,
  payload: credential
});
```

Le declenchement automatique doit rester non bloquant. Si aucune passkey n'est disponible, le formulaire email/password reste utilisable.

## Gestion des passkeys

L'utilisateur doit pouvoir :

- lister ses passkeys ;
- renommer une passkey ;
- supprimer une passkey.

Donnees exposees :

```ts
type PublicPasskey = {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt?: string;
};
```

Les credentials WebAuthn sensibles ne sont jamais exposes au client apres creation.

## Relation avec TOTP

TOTP ne peut pas etre desactive si au moins une passkey existe.

Le parcours attendu est :

1. supprimer les passkeys ;
2. invalider les backup codes actifs ;
3. desactiver TOTP.

Le produit consommateur peut afficher une UI explicite pour guider l'utilisateur dans cet ordre.
