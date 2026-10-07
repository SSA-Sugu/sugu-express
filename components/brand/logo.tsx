/**
 * components/brand/logo.tsx
 * Marque Sugu Express : tuile arrondie (corail) portant un colis de livraison
 * ivoire (ruban ambre) précédé de lignes de vitesse (« Express »), avec un
 * wordmark bicolore optionnel. SVG pur — net à toutes les tailles, aucun asset.
 */
export function SuguMark({ size = 40 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden
      className="shrink-0"
    >
      <rect width="48" height="48" rx="14" fill="#16A34A" />
      {/* lignes de vitesse (Express) */}
      <rect x="7" y="21.5" width="7" height="2.6" rx="1.3" fill="#FFFFFF" opacity="0.95" />
      <rect x="5" y="27.5" width="9" height="2.6" rx="1.3" fill="#FFFFFF" opacity="0.7" />
      {/* colis */}
      <rect x="19" y="16" width="20" height="19" rx="3.2" fill="#FFFFFF" />
      {/* ruban adhésif vert premium */}
      <rect x="27.4" y="16" width="3.2" height="19" fill="#064E3B" />
      {/* rabat supérieur */}
      <path d="M19 19.2a3.2 3.2 0 0 1 3.2-3.2h13.6a3.2 3.2 0 0 1 3.2 3.2v1.3H19v-1.3Z" fill="#064E3B" opacity="0.5" />
    </svg>
  );
}

export function SuguLogo({
  size = 40,
  wordmark = true,
  wordmarkClassName = "text-2xl",
}: {
  size?: number;
  wordmark?: boolean;
  wordmarkClassName?: string;
}) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <SuguMark size={size} />
      {wordmark ? (
        <span className={`font-extrabold tracking-tight text-ink ${wordmarkClassName}`}>
          Sugu <span className="text-primary">Express</span>
        </span>
      ) : null}
    </span>
  );
}
