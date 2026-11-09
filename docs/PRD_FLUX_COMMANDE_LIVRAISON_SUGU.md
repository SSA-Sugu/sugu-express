# Flux de commande et de livraison SUGU et Sugu Express

## Document de spécifications produit

**Statut :** Projet à valider par les équipes produit et opérations
**Périmètre produit :** Checkout SUGU, commandes marchands, livraison Sugu Express et règlement des commandes

## Résumé

Ce document décrit le parcours d’une commande, depuis le checkout du client jusqu’à la confirmation de la livraison et au règlement. Au checkout, le client choisit entre le retrait en boutique et la livraison. Pour une livraison, il choisit **Payer** (paiement en ligne conservé en séquestre jusqu’à la confirmation de la livraison) ou **Demander une livraison** (paiement à la livraison, en espèces). Le marchand organise ensuite la livraison lui-même ou la confie à Sugu Express. Un code de livraison confirme la remise de la commande et déclenche l’étape de paiement ou de clôture correspondante.

## Objectifs

- Permettre au client de choisir entre le retrait et la livraison, et de comprendre les modalités de paiement.
- Afficher clairement chaque commande au marchand et lui permettre de choisir qui effectue la livraison.
- Permettre au coursier Sugu Express de confirmer une livraison à l’aide du code fourni par le client.
- Ne débloquer ou régler les fonds qu’après la confirmation de la livraison prévue par le parcours.
- Garder les statuts de commande, de livraison et de paiement cohérents dans les interfaces du client, du marchand et du coursier.

## Acteurs

- **Client :** Passe et paie une commande en ligne, ou choisit le paiement à la livraison. Il reçoit le code de livraison.
- **Marchand :** Reçoit les commandes sur sa page marchand et les livre lui-même ou demande une livraison à Sugu Express.
- **Coursier Sugu Express :** Effectue la livraison et saisit le code du client dans l’application au moment de la remise.
- **Plateforme SUGU :** Enregistre les commandes, génère et transmet les codes, suit les statuts et coordonne les paiements.

## Parcours complet

```mermaid
flowchart TD
    A[Le client arrive au checkout] --> B{Mode de réception}
    B -->|Retrait en boutique| C[Le client paie]
    C --> D[Enregistrer la commande à retirer]
    D --> U[La commande apparaît sur la page marchand pour le retrait]
    B -->|Livraison| E{Mode de paiement}
    E -->|Payer| F[Ouvrir le paiement et encaisser le paiement en ligne]
    F --> G[Conserver les fonds en séquestre]
    E -->|Demander une livraison| H[Enregistrer la commande en paiement à la livraison]
    G --> I[Générer le code de livraison]
    H --> I
    I --> J[La commande à livrer apparaît sur la page marchand]
    J --> K{Qui effectue la livraison ?}
    K -->|Le marchand| L[Le marchand organise la livraison]
    K -->|Sugu Express| M[Le marchand demande une livraison]
    M --> N[La demande est transmise à Sugu Express]
    L --> O[Le client remet le code au marchand ou à son livreur]
    N --> P[Le client remet le code au coursier Sugu Express]
    O --> Q{Mode de paiement de la commande}
    P --> Q
    Q -->|Payer| R[Saisir le code dans l’application ; terminer la livraison et débloquer le paiement au marchand]
    Q -->|Demander une livraison| S[Encaisser les espèces pour le marchand et saisir le code pour clôturer la commande]
    S --> V{Qui a effectué la livraison ?}
    V -->|Le marchand| W[Le marchand conserve le paiement du client]
    V -->|Coursier Sugu Express| X[L’application indique au coursier de payer le marchand]
    R --> T[Notifier le client et le marchand]
    W --> T
    X --> T
```

## Exigences fonctionnelles

### 1. Checkout et création de commande

1. Le checkout doit proposer deux modes de réception : **Livraison** et **Retrait en boutique**.
2. Pour un **Retrait en boutique**, le client doit payer avant l’enregistrement de la commande. La commande est ensuite affichée sur la page marchand. Aucune mission Sugu Express n’est créée pour un retrait.
3. Pour une **Livraison**, le checkout doit proposer les choix de paiement **Payer** et **Demander une livraison**.
4. Le choix **Payer** ouvre le parcours de paiement. Une fois le paiement confirmé, la plateforme enregistre la commande et conserve les fonds en séquestre jusqu’à la confirmation de la livraison.
5. Le choix **Demander une livraison** enregistre la commande avec le paiement à la livraison. Le montant des produits ne doit pas être considéré comme déjà payé au checkout.
6. Dans les deux cas de livraison, un code est généré et associé à la commande et au client concerné.
7. La commande doit apparaître sur la page marchand avec son mode de réception et son mode de paiement clairement indiqués.

### 2. Choix du mode de livraison par le marchand

1. Pour une commande à livrer, le marchand peut organiser la livraison lui-même ou la demander à Sugu Express.
2. Si le marchand demande une livraison à Sugu Express, la plateforme doit créer ou transmettre une demande de livraison à Sugu Express et la relier à la commande d’origine.
3. Si le marchand organise lui-même la livraison, la commande doit pouvoir être livrée sans mission Sugu Express. Après avoir reçu physiquement le code du client, le marchand ou son livreur saisit ce code dans l’application pour confirmer la livraison.
4. Le mode de livraison choisi doit être visible par le marchand et reflété dans le statut de livraison de la commande.

### 3. Confirmation de livraison et règlement

1. Le client reçoit le code de livraison et le remet à la personne qui lui livre la commande.
2. Pour une livraison Sugu Express, le coursier saisit le code dans l’application coursier afin de clôturer sa course.
3. Pour une livraison organisée par le marchand, celui-ci saisit dans l’application le code qu’il a reçu en personne du client.
4. Le système doit vérifier que le code correspond à la bonne commande avant de confirmer la livraison. Un code incorrect ou associé à une autre commande ne doit ni clôturer une livraison ni déclencher un paiement.
5. Pour une commande **Payer**, la validation du code confirme la livraison et débloque au profit du marchand le paiement conservé en séquestre. Le client et le marchand reçoivent une notification indiquant que la livraison est confirmée et que le paiement a été débloqué.
6. Pour une commande **Demander une livraison**, le marchand est le destinataire du paiement en espèces du client. Si le marchand effectue la livraison, il reçoit les espèces du client et saisit le code dans l’application pour clôturer la commande. Si un coursier Sugu Express effectue la livraison, il saisit le code après la remise ; l’application lui indique ensuite de payer le marchand. La commande est clôturée après validation du code et enregistrement de la remise des espèces au marchand.
7. Le processus de règlement doit être le même que la livraison soit effectuée par le marchand ou par Sugu Express ; seul l’acteur qui saisit le code change selon le parcours.
8. La validation du code, la confirmation de livraison, le déblocage du paiement en séquestre et le règlement en espèces doivent être enregistrés sur la commande d’origine pour assurer le suivi et faciliter le support.

## Règles métier

- **Payer** signifie que le client paie en ligne avant la livraison. Les fonds sont conservés en séquestre jusqu’à la saisie d’un code de livraison valide, puis débloqués au profit du marchand.
- **Demander une livraison** signifie que la commande est enregistrée avec un paiement en espèces à la livraison et que le marchand reçoit le paiement du client. Si le marchand livre lui-même, il prend les espèces et saisit le code pour clôturer la commande. Si Sugu Express livre, le coursier saisit le code et l’application lui indique de payer le marchand.
- Le retrait en boutique nécessite un paiement avant l’enregistrement de la commande et ne suit pas le parcours de livraison décrit ici.
- Le code prouve la remise de la commande. Il doit être associé à une seule commande et ne peut pas être réutilisé pour en clôturer une autre.
- Dans ce parcours, le marchand ou le coursier ne peut pas confirmer la livraison en se contentant de la marquer comme livrée : le code valide est requis.
- La livraison organisée par le marchand doit rester possible même si Sugu Express n’est pas disponible.

## Statuts minimaux à prévoir

Le système doit distinguer les statuts de commande, de paiement et de livraison afin que chaque partie comprenne l’avancement :

| Domaine | Statuts minimaux impliqués par le parcours |
|---|---|
| Commande | Enregistrée ; en attente de traitement ; terminée ; annulée (si l’annulation est prise en charge) |
| Paiement | En attente de paiement ; fonds en séquestre ; paiement à la livraison ; débloqué/réglé ; échoué ou remboursé (si ces cas sont pris en charge) |
| Livraison | Sans objet (retrait) ; en attente d’action du marchand ; demandée à Sugu Express ; en cours ; terminée ; exception (si ce cas est pris en charge) |

Les noms exacts des statuts et leurs transitions doivent correspondre aux modèles de données SUGU et Sugu Express existants.

## Critères d’acceptation

1. Le client peut choisir le retrait en boutique, payer et créer une commande visible sur la page marchand, sans création de mission de livraison.
2. Le client peut choisir la livraison et **Payer**, terminer le paiement et obtenir une commande enregistrée avec les fonds en séquestre et un code de livraison généré.
3. Le client peut choisir la livraison et **Demander une livraison** ; la commande est enregistrée comme payable à la livraison et un code est généré.
4. Le marchand peut demander une livraison à Sugu Express ou organiser la livraison lui-même.
5. Un coursier Sugu Express peut saisir le code correspondant à la commande et clôturer sa course.
6. Le marchand peut saisir le code reçu du client pour terminer une livraison qu’il gère lui-même.
7. Pour une commande **Payer**, un code valide confirme la livraison et débloque le paiement en séquestre au profit du marchand. Pour **Demander une livraison**, le marchand reçoit les espèces et saisit le code pour clôturer la commande ; si Sugu Express livre, le coursier saisit le code et l’application lui indique de payer le marchand.
8. Un code erroné, expiré ou déjà utilisé ne peut pas clôturer une autre commande ni déclencher un second règlement.
9. Après la confirmation par code, le client reçoit une notification qui explique le statut de sa commande et le paiement effectué ou à effectuer.
10. L’historique de la commande et de la livraison indique qui a confirmé la remise et quel mode de livraison a été utilisé.

## Cas d’exception et opérations

Avant la mise en production, le produit doit définir une réponse sûre et compréhensible pour les cas suivants :

- Le paiement d’une commande **Payer** échoue ou sa confirmation n’est pas reçue.
- Le client ne peut pas fournir le code, ou le code saisi est incorrect ou expiré.
- Une livraison est annulée, retournée ou signalée comme incident après la mise en séquestre des fonds.
- Une demande de livraison Sugu Express ne peut pas être attribuée ou est refusée.
- Les espèces ont été encaissées, mais le règlement ne peut pas être finalisé.
- Le client demande un remboursement ou la commande est annulée avant la remise.

Dans ces situations, le système ne doit pas débloquer les fonds ni marquer la livraison comme terminée sans procédure de résolution autorisée.

## Décisions produit à confirmer

1. **Paiement du retrait :** le parcours impose un paiement avant l’enregistrement de la commande, mais ne précise pas si le paiement doit obligatoirement être en ligne ou si d’autres moyens sont acceptés.
2. **Règles du code :** confirmer sa durée de validité, le nombre de tentatives autorisées, la procédure de renvoi et le processus de support si le code est indisponible ou compromis.
3. **Notifications :** confirmer les canaux (dans l’application, SMS ou autres) et les événements qui déclenchent une notification à chaque acteur.
4. **Autorisations pour les livraisons du marchand :** confirmer quels rôles marchands authentifiés peuvent saisir un code et clôturer une commande.

## Indicateurs de réussite

- Pourcentage des commandes checkout qui suivent un parcours de traitement valide.
- Taux de livraison terminée pour Sugu Express et pour les livraisons gérées par le marchand.
- Part des livraisons terminées et confirmées par un code valide.
- Taux d’échec de paiement et d’exception de règlement, ventilé par mode de paiement.
- Délai entre la création de la commande et la confirmation de la livraison.
- Nombre de demandes au support liées aux paiements, aux codes ou à la confusion sur le statut de livraison.
