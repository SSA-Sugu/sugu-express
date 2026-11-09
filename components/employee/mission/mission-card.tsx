/**
 * components/employee/mission/mission-card.tsx
 * Carte opérationnelle de la mission active : référence de commande, contacts
 * (marchand : fil de discussion + appel ; client : numéro affiché en gras,
 * appel + WhatsApp / SMS externes, aucun fil intégré — migration 007), rémunération réelle, horodatages d'étape déjà
 * validés (audit visible), CTA de point d'étape et signalement de problème.
 * Composant serveur ; les interactions sont déléguées aux composants clients
 * importés.
 */
import { Banknote, CheckCircle2, Phone, ShieldAlert, Store, Undo2, User } from "lucide-react";
import type { Mission } from "@/lib/sugu/employee/types";
import { INCIDENT_TYPE_LABELS } from "@/lib/sugu/employee/types";
import { formatTime, formatXof } from "@/lib/sugu/format";
import { Badge, Card } from "@/components/ui";
import CheckpointButton from "./checkpoint-button";
import ChatShortcut from "./chat-shortcut";
import ClientMessagePicker from "./client-message-picker";
import IssueSheet from "./issue-sheet";
import CodPaymentLinkButton from "./cod-payment-link-button";
import MerchantRemittanceButton from "./merchant-remittance-button";

/** Ligne d'horodatage validé (audit des jalons, affichée sous la carte). */
function AuditLine({ label, at }: { label: string; at: string | null }) {
  if (!at) return null;
  return (
    <p className="flex min-w-0 items-center justify-between gap-3 text-caption text-ink-soft">
      <span className="min-w-0 flex-1">{label}</span>
      <span className="shrink-0 font-semibold tabular-nums">{formatTime(at)}</span>
    </p>
  );
}

export default function MissionCard({ mission }: { mission: Mission }) {
  const closed = mission.step === "blocked" || mission.step === "returned" || mission.step === "delivered";
  const productsSettled =
    Boolean(mission.isCodPaidOnline) || Boolean(mission.merchantCashRemittedAt);
  const totalCodToCollect =
    (mission.fee ?? 0) +
    (mission.isCod && !productsSettled ? (mission.productTotal ?? 0) : 0);

  return (
    <Card className="grid w-full min-w-0 gap-4 overflow-hidden p-5">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Badge variant="secondary" className="max-w-full truncate font-bold">
            {mission.orderRef}
          </Badge>
          {mission.isCod ? (
            <Badge variant="outline" className="text-[10px] font-semibold text-amber-700 border-amber-300 bg-amber-50">
              Paiement à la livraison
            </Badge>
          ) : (
            <Badge variant="outline" className="text-[10px] font-semibold text-leaf-deep border-leaf-soft bg-leaf-soft/30">
              Payée en ligne
            </Badge>
          )}
        </div>
        {mission.isCod ? (
          <div className="text-right">
            <p className="min-w-0 shrink-0 whitespace-nowrap text-body font-bold text-ink">
              {formatXof(totalCodToCollect)}
              <span className="ml-1 text-caption font-normal text-ink-soft">à encaisser</span>
            </p>
            <p className="text-[11px] text-ink-soft">
              {productsSettled
                ? "Produits déjà réglés"
                : `dont ${formatXof(mission.productTotal ?? 0)} pour le marchand`}
            </p>
          </div>
        ) : mission.fee != null ? (
          <p className="min-w-0 shrink-0 whitespace-nowrap text-right text-body font-bold text-ink">
            {formatXof(mission.fee)}
            <span className="ml-1 text-caption font-normal text-ink-soft">à encaisser</span>
          </p>
        ) : null}
      </div>

      {/* Le lien de paiement des produits arrive avec la mission dès qu'elle
          est attribuée, jusqu'au règlement (cod-link.ts). */}
      {mission.isCod && mission.codPaymentLinkAvailable ? (
        <CodPaymentLinkButton
          deliveryId={mission.id}
          orderRef={mission.orderRef}
          recipientName={mission.recipientFirstName}
          recipientPhone={mission.recipientPhone}
          initialUrl={mission.codPaymentUrl ?? null}
          stage={mission.codPaymentStage ?? "on_route"}
        />
      ) : null}

      {mission.isCod && mission.isCodPaidOnline && !mission.merchantCashRemittedAt ? (
        <p className="flex items-center gap-2 rounded-2xl bg-leaf-soft/50 px-3.5 py-2.5 text-caption font-semibold text-leaf-deep">
          <CheckCircle2 className="size-4 shrink-0 text-primary" />
          Produits réglés par lien — aucune remise d&apos;espèces au marchand.
        </p>
      ) : null}

      {/* Parcours COD : remise des espèces au marchand après livraison */}
      {mission.isCod && mission.step === "delivered" && !productsSettled ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
          <div className="flex items-start gap-2.5">
            <Banknote className="mt-0.5 size-5 shrink-0 text-amber-800" />
            <div className="min-w-0 flex-1">
              <h4 className="text-sm font-bold text-amber-950">
                Espèces à remettre au marchand : {formatXof(mission.merchantCashAmount || mission.productTotal || 0)}
              </h4>
              <p className="mt-1 text-caption leading-relaxed text-amber-900">
                Vous avez encaissé le règlement des produits auprès du client. Réglez{" "}
                <span className="font-semibold">{mission.merchantName}</span> : soit en ligne avec le lien de
                paiement ci-dessus, soit en lui remettant cette somme puis en confirmant le versement.
              </p>
              <div className="mt-3">
                <MerchantRemittanceButton deliveryId={mission.id} merchantName={mission.merchantName} />
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {mission.isCod && mission.merchantCashRemittedAt ? (
        <p className="flex items-center gap-2 rounded-2xl bg-leaf-soft/50 px-3.5 py-2.5 text-caption font-semibold text-leaf-deep">
          <CheckCircle2 className="size-4 shrink-0 text-primary" />
          Espèces remises au marchand ({formatXof(mission.merchantCashAmount || mission.productTotal || 0)})
        </p>
      ) : null}

      {/* État exceptionnel : le coursier comprend immédiatement la situation. */}
      {mission.step === "blocked" ? (
        <p className="flex items-center gap-2 rounded-2xl bg-destructive/10 px-3.5 py-3 text-caption font-semibold text-destructive">
          <ShieldAlert className="size-4 shrink-0" />
          {mission.openIncidentType
            ? `${INCIDENT_TYPE_LABELS[mission.openIncidentType]} — le support Sugu traite la livraison.`
            : "Le support Sugu traite cette livraison."}
        </p>
      ) : null}
      {mission.step === "returned" ? (
        <p className="flex items-center gap-2 rounded-2xl bg-sand px-3.5 py-3 text-caption font-semibold text-ink-soft">
          <Undo2 className="size-4 shrink-0" />
          {mission.openIncidentType
            ? `${INCIDENT_TYPE_LABELS[mission.openIncidentType]} — commande retournée au marchand.`
            : "Commande retournée au marchand."}
        </p>
      ) : null}

      {/* Contacts opérationnels : marchand (retrait, fil + appel) puis
          client (livraison : numéro affiché, appel ou WhatsApp / SMS externes
          — aucun fil intégré) */}
      <div className="grid gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-leaf-soft text-leaf-deep">
            <Store className="size-4" strokeWidth={1.9} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-ink">{mission.merchantName}</p>
            <p className="text-caption text-ink-soft">Retrait de la commande</p>
          </div>
          {mission.merchantPhone ? (
            <a
              href={`tel:${mission.merchantPhone.replace(/\s+/g, "")}`}
              aria-label={`Appeler ${mission.merchantName}`}
              className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sand text-leaf-deep transition-all hover:bg-sand-strong active:scale-95"
            >
              <Phone className="size-4" />
            </a>
          ) : null}
        </div>

        <div className="flex items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-sand text-forest">
            <User className="size-4" strokeWidth={1.9} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-ink">{mission.recipientFirstName}</p>
            {mission.recipientPhone ? (
              <p
                aria-label={`Numéro du client ${mission.recipientPhone}`}
                className="truncate text-sm font-bold text-ink"
              >
                {mission.recipientPhone}
              </p>
            ) : null}
          </div>
          {mission.recipientPhone ? (
            <a
              href={`tel:${mission.recipientPhone.replace(/\s+/g, "")}`}
              aria-label={`Appeler ${mission.recipientFirstName}`}
              className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sand text-leaf-deep transition-all hover:bg-sand-strong active:scale-95"
            >
              <Phone className="size-4" />
            </a>
          ) : null}
        </div>
      </div>

      <div className="grid min-w-0 grid-cols-2 gap-2">
        {/* Fil intégré : uniquement le marchand (boutique de retrait).
            Le client se contacte hors app : appel (icône ci-dessus) ou
            WhatsApp / SMS via le sélecteur — jamais de fil intégré. */}
        <ChatShortcut deliveryId={mission.id} label="Contacter le marchand" />
        {mission.recipientPhone ? (
          <ClientMessagePicker phone={mission.recipientPhone} clientName={mission.recipientFirstName} />
        ) : null}
      </div>

      <CheckpointButton
        key={`${mission.id}:${mission.step}`}
        deliveryId={mission.id}
        step={mission.step}
        otpAttempts={mission.otpAttempts ?? 0}
        otpLockedUntil={mission.otpLockedUntil ?? null}
      />

      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="grid min-w-0 flex-1 gap-1">
          <AuditLine label="Départ vers le restaurant" at={mission.routeToPickupAt} />
          <AuditLine label="Commande récupérée" at={mission.pickedUpAt} />
          <AuditLine label="Départ vers le client" at={mission.routeToClientAt} />
          <AuditLine label="Livraison confirmée (code client)" at={mission.otpVerifiedAt ?? null} />
          <AuditLine label="Espèces remises au marchand" at={mission.merchantCashRemittedAt ?? null} />
          <AuditLine label="Retour au marchand" at={mission.returnedAt ?? null} />
        </div>
        {!closed ? <IssueSheet deliveryId={mission.id} hasIncident={mission.hasIncident} /> : null}
      </div>
    </Card>
  );
}
