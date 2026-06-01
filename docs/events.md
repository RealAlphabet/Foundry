# Events

Foundation Core doit disposer d'un système d'événements.

Ce n'est PAS un système complet d'event sourcing.

Objectif :

* audit
* analytics
* monitoring
* debugging

Modèle :

```ts
Event {
  id

  actorId

  type

  payload

  createdAt
}
```

Exemples :

```txt
user.created

user.updated

session.created

session.revoked

oauth.connected

oauth.disconnected

totp.enabled

totp.disabled
```

API :

```ts
eventBus.emit(
  "user.created",
  payload
);
```

Tous les modules doivent pouvoir publier des événements via une interface unique.

Les événements doivent être persistés.
