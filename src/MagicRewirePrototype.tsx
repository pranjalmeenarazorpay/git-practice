/**
 * Magic Rewire BX — Payment-methods prototype (single-file bundle)
 *
 * Self-contained TSX with:
 *   - PaymentMethods (separated-card view with badges + highlights + collapse)
 *   - PaymentMethodsDefault (compact stitched view)
 *   - ControlPanel (Default/Customize toggle + 5-step config UI)
 *   - PayBadge (centered hanging ribbon)
 *   - PayBadgeInline (above-price pill)
 *   - All types, constraint helpers, default config
 *
 * Image assets are loaded from a hosted Vercel deploy. To run on your own
 * domain, swap the `${HOST}` URL prefix below.
 *
 * Requires: React 18+, Tailwind CSS (with arbitrary value support).
 */

import React, { useState } from 'react';


// ─── config.ts ───────────────────────────────────────────────────────────
// ─── Single source of truth for badge + highlight state ──────────────────
// `defaultConfig` is the startup config. The ControlPanel writes here via
// React state. All cross-card constraints live in this file as pure functions
// so both the UI and the renderer agree on what's legal.

const CARD_IDS = ['upi', 'cards', 'netbanking', 'emi', 'cod'] as const;
type CardId = (typeof CARD_IDS)[number];

type BadgeColor = 'green' | 'red' | 'black';
type HighlightColor = 'green' | 'black';
/** How badges render on each card.
 *  - 'centered': ribbon sitting centered above the card border (default).
 *  - 'above-price': inline pill, inside the card, above the price column. */
type BadgeLayout = 'centered' | 'above-price';

/** Price-visibility modes:
 *   - 'full': show both strikethrough (was-price) and regular price
 *   - 'no-strike': hide the strikethrough only; keep the regular price
 *   - 'none': hide both prices entirely (arrow stays)
 */
type PriceMode = 'full' | 'no-strike' | 'none';

type BadgeSetting = { color: BadgeColor; text: string };
type HighlightSetting = { cardId: CardId; color: HighlightColor };

type CardConfig = {
  badges: Partial<Record<CardId, BadgeSetting | null>>;
  highlight: HighlightSetting | null;
  priceMode: PriceMode;
  badgeLayout: BadgeLayout;
};

// fill = pill body. shade = the tail triangles. Each shade is a noticeably
// darker variant of the corresponding fill (~40% darker by L) so the tails
// always read as a separate, deeper colour against the pill.
const BADGE_COLOR_HEX: Record<BadgeColor, { fill: string; shade: string }> = {
  green: { fill: '#008743', shade: '#004a25' },
  red:   { fill: '#c91d1d', shade: '#6b0707' },
  black: { fill: '#1c1c1c', shade: '#000000' },
};

const HIGHLIGHT_COLOR_HEX: Record<HighlightColor, string> = {
  green: '#008743',
  black: '#1c1c1c',
};

/** Tint used for the UPI embedded-providers area when UPI is highlighted.
 *  The grid of provider cards (Google Pay / PayTM / PhonePe / More) sits on
 *  this background, so it stays light to preserve contrast with the inner
 *  white cards.
 */
const HIGHLIGHT_LIGHT_HEX: Record<HighlightColor, string> = {
  green: '#e6f3ec',
  black: '#ececec',
};

const CARD_LABELS: Record<CardId, string> = {
  upi: 'UPI',
  cards: 'Cards',
  netbanking: 'Netbanking',
  emi: 'EMI',
  cod: 'Cash on Delivery',
};

const MAX_BADGES = 3;

const defaultConfig: CardConfig = {
  badges: {
    upi:   { color: 'green', text: 'Pay online to get 10% off' },
    cards: { color: 'green', text: 'Pay online to get 10% off' },
    emi:   { color: 'green', text: 'Pay online to get 10% off' },
  },
  highlight: null,
  priceMode: 'full',
  badgeLayout: 'centered',
};

// ─── Constraints ─────────────────────────────────────────────────────────
// Rules:
//   - At most MAX_BADGES (3) badges across all cards.
//   - At most 1 RED badge.
//   - GREEN and BLACK badges cannot co-exist (any green ⇒ no black, and vice versa).
//   - At most 1 highlighted card.
//   - PER-CARD: the highlighted card's own badge color (if any) must differ from
//     its highlight color. Badges on OTHER cards don't constrain the highlight.

/** Return the set of badge colors currently used on cards OTHER than `excludeCardId`. */
function otherBadgeColors(config: CardConfig, excludeCardId?: CardId): BadgeColor[] {
  return Object.entries(config.badges)
    .filter(([id, v]) => v != null && id !== excludeCardId)
    .map(([, v]) => (v as BadgeSetting).color);
}

/** Which badge colors are still legal for a given card given the current config?
 *  The highlight-color check only applies when THIS card is the highlighted one. */
function allowedBadgeColors(config: CardConfig, cardId: CardId): BadgeColor[] {
  const others = otherBadgeColors(config, cardId);
  const hasRed = others.includes('red');
  const hasGreen = others.includes('green');
  const hasBlack = others.includes('black');
  // Only the highlighted card itself feels the cross-constraint.
  const isHighlighted = config.highlight?.cardId === cardId;
  const highlightColor = isHighlighted ? config.highlight!.color : undefined;
  const out: BadgeColor[] = [];
  if (!hasRed) out.push('red'); // rule: max 1 red
  if (!hasBlack && highlightColor !== 'green') out.push('green'); // rule: no green+black mix; if this card is highlighted green, no green badge here
  if (!hasGreen && highlightColor !== 'black') out.push('black');
  return out;
}

/** Which highlight colors are legal for a specific card?
 *  If the card has no badge (or a red one), both green and black are allowed.
 *  Only a green/black badge on THIS card blocks the matching highlight color.
 *  Badges on OTHER cards have no effect. */
function allowedHighlightColors(
  config: CardConfig,
  cardId?: CardId | null,
): HighlightColor[] {
  if (!cardId) return ['green', 'black'];
  const badge = config.badges[cardId];
  if (!badge || badge.color === 'red') return ['green', 'black'];
  // Badge is green or black — block the matching highlight color
  return (['green', 'black'] as HighlightColor[]).filter((c) => c !== badge.color);
}

/** Can we add a badge to a card not currently in `config.badges`? */
function canAddBadgeSlot(config: CardConfig): boolean {
  return Object.values(config.badges).filter((b) => b != null).length < MAX_BADGES;
}

/** Default badge color for a new slot — picks the first legal color. */
function pickDefaultBadgeColor(config: CardConfig, cardId: CardId): BadgeColor | null {
  const allowed = allowedBadgeColors(config, cardId);
  return allowed[0] ?? null;
}

// ─── Global badge-color abstraction (used by the ControlPanel) ─────────────
// The rules guarantee that all non-red badges share the same color. We treat
// that shared color as a "global" toggle the user can flip between green and
// black, with an independent "which one card is red" override.

/** The color shared by all non-red badges, or `null` if there are no non-red
 *  badges (i.e. the config has only a red badge or no badges at all). */
function getGlobalBadgeColor(config: CardConfig): HighlightColor | null {
  for (const b of Object.values(config.badges)) {
    if (b && b.color !== 'red') return b.color;
  }
  return null;
}

/** The card currently set to red, or null. (At most 1 by construction.) */
function getRedCardId(config: CardConfig): CardId | null {
  for (const [id, b] of Object.entries(config.badges)) {
    if (b?.color === 'red') return id as CardId;
  }
  return null;
}

/** Set the global (non-red) badge color, flipping every non-red badge.
 *  If the highlighted card's badge would now match the highlight color, the
 *  highlight is flipped to the other legal value (per-card cross-constraint). */
function setGlobalBadgeColor(config: CardConfig, color: HighlightColor): CardConfig {
  const next: CardConfig = { ...config, badges: { ...config.badges } };
  for (const id of Object.keys(next.badges) as CardId[]) {
    const b = next.badges[id];
    if (b && b.color !== 'red') next.badges[id] = { ...b, color };
  }
  // Only resolve a conflict when the HIGHLIGHTED card itself has a badge that
  // now matches the highlight color. Badges on other cards don't constrain.
  if (next.highlight) {
    const hBadge = next.badges[next.highlight.cardId];
    if (hBadge && hBadge.color === next.highlight.color) {
      next.highlight = {
        ...next.highlight,
        color: next.highlight.color === 'green' ? 'black' : 'green',
      };
    }
  }
  return next;
}

/** Mark exactly one card as red; clears any previous red. Pass `null` to drop
 *  the red back to the current global color. */
function setRedCard(config: CardConfig, cardId: CardId | null): CardConfig {
  const next: CardConfig = { ...config, badges: { ...config.badges } };
  const global = getGlobalBadgeColor(next) ?? 'green';
  // Clear any existing red back to the global
  for (const id of Object.keys(next.badges) as CardId[]) {
    const b = next.badges[id];
    if (b?.color === 'red') next.badges[id] = { ...b, color: global };
  }
  // Set the new red (if any). Only legal when the card is already a badge slot.
  if (cardId && next.badges[cardId]) {
    next.badges[cardId] = { ...next.badges[cardId]!, color: 'red' };
  }
  return next;
}

/**
 * Enforce constraints by mutating a copy:
 *  - Drops badges beyond MAX_BADGES (keeps first 3 by insertion order).
 *  - If green/black co-exist among badges, keeps the first color seen and drops the others.
 *  - If multiple reds, keeps the first.
 *  - PER-CARD: if the highlighted card has a badge of the SAME color as the highlight,
 *    the highlight is cleared. Badges on OTHER cards don't constrain the highlight.
 */
function clamp(config: CardConfig): CardConfig {
  const entries = Object.entries(config.badges).filter(([, v]) => v != null) as [
    CardId,
    BadgeSetting,
  ][];
  const kept: [CardId, BadgeSetting][] = [];
  let seenRed = false;
  let seenGreen = false;
  let seenBlack = false;
  for (const [id, b] of entries) {
    if (kept.length >= MAX_BADGES) break;
    if (b.color === 'red' && seenRed) continue;
    if (b.color === 'green' && seenBlack) continue;
    if (b.color === 'black' && seenGreen) continue;
    if (b.color === 'red') seenRed = true;
    if (b.color === 'green') seenGreen = true;
    if (b.color === 'black') seenBlack = true;
    kept.push([id, b]);
  }
  const badges = Object.fromEntries(kept) as CardConfig['badges'];
  let highlight = config.highlight;
  if (highlight) {
    const hBadge = badges[highlight.cardId];
    if (hBadge && hBadge.color === highlight.color) {
      // Highlighted card has a badge of the same color — drop the highlight.
      highlight = null;
    }
  }
  return {
    badges,
    highlight,
    priceMode: config.priceMode ?? 'full',
    badgeLayout: config.badgeLayout ?? 'centered',
  };
}

// ─── PayBadge.tsx ────────────────────────────────────────────────────────
type PayBadgeProps = {
  color: BadgeColor;
  text: string;
  /** Distance from top of the positioning context (in px). Negative means above. */
  topPx?: number;
};

/**
 * Ribbon badge that hangs from the top edge of a payment card.
 *
 * Shape per Figma node 3612:15662:
 *   - Main pill: flat top, rounded-bottom corners (radius ~10.4px), filled with
 *     the badge color, 16px tall. Carries a subtle drop shadow.
 *   - Two small 8×8 dark right-triangle "tails" at the top-OUTER corners of
 *     the pill, filled with the darker shade of the pill colour.
 *   - The badge wrapper is positioned so the pill body straddles the card's
 *     top edge (≈4 px above + 12 px overlapping). The triangle SVGs are
 *     clipped (`clip-path: inset(0 0 50% 0)`) so only the top half above the
 *     card border renders — the bottom half that would visually overlap the
 *     card is hidden, giving the "tucked behind the card" look without
 *     fighting stacking-context issues from negative z-index.
 */
function PayBadge({ color, text, topPx = -1 }: PayBadgeProps) {
  const { fill, shade } = BADGE_COLOR_HEX[color];
  // Hides the bottom half of the triangle (the portion that would overlap
  // visually into the card area).
  const clipOverlap = { clipPath: 'inset(0 0 50% 0)' } as const;
  return (
    <div
      className="absolute left-0 right-0 flex justify-center pointer-events-none"
      style={{ top: topPx }}
      aria-hidden="true"
    >
      <div className="relative flex">
        {/* Left tail — visible only above the card */}
        <svg
          width="8"
          height="8"
          viewBox="0 0 8 8"
          className="absolute right-full top-0 block"
          style={clipOverlap}
        >
          <path d="M8 8 L8 0 L0 8 Z" fill={shade} />
        </svg>

        {/* Pill — sits on top of the card with a subtle drop shadow */}
        <div
          className="flex items-center justify-center h-[16px] px-[10px] whitespace-nowrap"
          style={{
            backgroundColor: fill,
            borderBottomLeftRadius: 10.383,
            borderBottomRightRadius: 10.383,
            boxShadow: '0 1px 2px rgba(25,40,57,0.18)',
          }}
        >
          <p className="font-['Inter'] font-medium text-[10px] leading-[18px] text-white">
            {text}
          </p>
        </div>

        {/* Right tail — mirror, also clipped to top half */}
        <svg
          width="8"
          height="8"
          viewBox="0 0 8 8"
          className="absolute left-full top-0 block"
          style={clipOverlap}
        >
          <path d="M0 8 L0 0 L8 8 Z" fill={shade} />
        </svg>
      </div>
    </div>
  );
}

// ─── PayBadgeInline.tsx ──────────────────────────────────────────────────
type PayBadgeInlineProps = {
  color: BadgeColor;
  text: string;
};

/**
 * Inline pill badge variant — sits INSIDE the card, above the price column.
 * Used when `badgeLayout === 'above-price'`. Unlike the centered ribbon
 * variant, this has no tails and uses fully rounded corners (it doesn't
 * "hang" from the card edge).
 */
function PayBadgeInline({ color, text }: PayBadgeInlineProps) {
  const { fill } = BADGE_COLOR_HEX[color];
  return (
    <div
      className="inline-flex items-center justify-center h-[20px] px-[8px] rounded-[4px] whitespace-nowrap"
      style={{ backgroundColor: fill }}
      aria-hidden="true"
    >
      <p className="font-['Inter'] font-medium text-[10px] leading-[14px] text-white">
        {text}
      </p>
    </div>
  );
}

// ─── PaymentMethods.tsx ──────────────────────────────────────────────────
// Vertical delta when UPI/Netbanking flips between collapsed and expanded.
// UPI expanded section height ≈ 134px (lavender area + padding).
const EXPANDED_DELTA = 134;
// Extra height for cards whose subtext wraps to a second line (Cards, EMI).
const WRAP_DELTA = 14;

const imgChunkWallet = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgChunkWallet.svg";
const imgP = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgP.svg";
const imgNetbanking = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgNetbanking.svg";
const imgCard = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgCard.svg";
const imgUpi = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgUpi.svg";
const imgImage = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgImage.png";
const imgImage1 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgImage1.png";
const imgImage2 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgImage2.png";
const imgImage3 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgImage3.png";
const imgIcon = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgIcon.svg";
const imgVector = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgVector.svg";
const imgIcon1 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgIcon1.svg";
const imgStarGlass = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgStarGlass.svg";
const imgIcon2 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgIcon2.svg";
const imgImage4 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgImage4.png";
const imgImage5 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgImage5.png";
const imgImage6 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgImage6.png";
const imgImage7 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgImage7.png";
const imgFrame = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgFrame.svg";
const imgChunkCircleCheckmark = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgChunkCircleCheckmark.svg";
const imgChunkScribble = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgChunkScribble.svg";
const imgEllipse2122 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgEllipse2122.svg";
const imgEllipse2123 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgEllipse2123.svg";
const imgEllipse2124 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgEllipse2124.svg";
const img = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_img.svg";
const img1 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_img1.svg";
const imgGroup1321316150 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgGroup1321316150.svg";
const imgSubtract = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgSubtract.svg";
const imgSubtract1 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgSubtract1.svg";
const imgGroup1321316133 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgGroup1321316133.svg";
const imgGroup1321316135 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgGroup1321316135.svg";
const imgGroup1321316146 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgGroup1321316146.svg";
const imgGroup1321316151 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgGroup1321316151.svg";
const imgSubtract2 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgSubtract2.svg";
const imgSubtract3 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgSubtract3.svg";
const imgShield = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgShield.svg";
const imgRzpLogo = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgRzpLogo.svg";
const imgRtbLogo = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgRtbLogo.svg";
const imgImage8 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgImage8.png";
const imgImage9 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgImage9.png";
const imgImage10 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgImage10.png";
const imgImage11 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgImage11.png";
const imgImage24563 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgImage24563.png";
const imgVector1 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgVector1.svg";
const imgVector2 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgVector2.svg";
const imgBase = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgBase.svg";
const imgHome = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgHome.svg";
const imgLock = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgLock.svg";
const imgMore = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgMore.svg";
const imgVector3 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgVector3.svg";
const imgMavenshop = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgMavenshop.svg";
const imgVector4 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgVector4.svg";
const imgGroup = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgGroup.svg";
const imgVector5 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgVector5.svg";
const imgVector6 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgVector6.svg";
const imgVector7 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgVector7.svg";
const imgVector8 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgVector8.svg";
const imgGroup1 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgGroup1.svg";
const imgVector9 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgVector9.svg";
const imgVector10 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pm_imgVector10.svg";

type ProvidersIconsProps = {
  className?: string;
  icon?: "Yes";
  type?: "Card" | "EMI" | "Netbanking" | "UPI" | "WAllet";
};

function ProvidersIcons({ className, icon = "Yes", type = "WAllet" }: ProvidersIconsProps) {
  const isCardAndYes = type === "Card" && icon === "Yes";
  const isEmiAndYes = type === "EMI" && icon === "Yes";
  const isNetbankingAndYes = type === "Netbanking" && icon === "Yes";
  const isUpiAndYes = type === "UPI" && icon === "Yes";
  return (
    <div className={className || "relative size-[24px]"} id={isUpiAndYes ? "node-5_9129" : isCardAndYes ? "node-5_9125" : isNetbankingAndYes ? "node-5_9122" : isEmiAndYes ? "node-5_9118" : "node-5_9113"}>
      {type === "WAllet" && icon === "Yes" && (
        <div className="-translate-x-1/2 -translate-y-1/2 absolute left-1/2 size-[16px] top-1/2" data-node-id="5:9114" data-name="chunk/wallet">
          <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgChunkWallet} />
        </div>
      )}
      {isEmiAndYes && (
        <div className="-translate-x-1/2 -translate-y-1/2 absolute left-1/2 size-[16px] top-1/2" data-node-id="5:9119" data-name="P">
          <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgP} />
        </div>
      )}
      {isNetbankingAndYes && (
        <div className="-translate-x-1/2 -translate-y-1/2 absolute left-1/2 size-[16px] top-1/2" data-node-id="5:9123" data-name="Netbanking">
          <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgNetbanking} />
        </div>
      )}
      {isCardAndYes && (
        <div className="-translate-x-1/2 -translate-y-1/2 absolute left-1/2 size-[16px] top-1/2" data-node-id="5:9126" data-name="Card">
          <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgCard} />
        </div>
      )}
      {isUpiAndYes && (
        <div className="-translate-x-1/2 -translate-y-1/2 absolute left-1/2 size-[16px] top-1/2" data-node-id="5:9130" data-name="UPI">
          <div className="absolute inset-[0_-0.19%_0_0]">
            <img alt="" className="block max-w-none size-full" src={imgUpi} />
          </div>
        </div>
      )}
    </div>
  );
}

type ProviderIconProps = {
  className?: string;
  type?: "Google Pay" | "PhonePe" | "PayTM";
};

function ProviderIcon({ className, type = "Google Pay" }: ProviderIconProps) {
  const isPayTm = type === "PayTM";
  const isPhonePe = type === "PhonePe";
  return (
    <div className={className || "bg-[white] border border-[rgba(108,132,157,0.18)] border-solid relative rounded-[32px] size-[26px]"} id={isPayTm ? "node-107_32959" : isPhonePe ? "node-107_32957" : "node-107_32955"}>
      <div className={`absolute ${isPayTm ? "h-[15px] left-px top-[5px] w-[22px]" : isPhonePe ? "-translate-x-1/2 -translate-y-1/2 left-1/2 size-[18px] top-1/2" : "left-[4px] mix-blend-darken size-[16px] top-[4px]"}`} id={isPayTm ? "node-107_32960" : isPhonePe ? "node-107_32958" : "node-107_32956"} data-name="Image">
        {["Google Pay", "PhonePe"].includes(type) && (
          <div className="absolute inset-0 overflow-hidden pointer-events-none">
            <img alt="" className={`absolute max-w-none ${isPhonePe ? "left-0 size-full top-0" : "left-[-15.64%] size-[131.28%] top-[-15.64%]"}`} src={isPhonePe ? imgImage1 : imgImage} />
          </div>
        )}
        {isPayTm && <img alt="" className="absolute inset-0 max-w-none object-cover pointer-events-none size-full" src={imgImage2} />}
      </div>
    </div>
  );
}

type ProviderIcon1Props = {
  className?: string;
  type?: "HDFC" | "Google Pay";
};

function ProviderIcon1({ className, type = "HDFC" }: ProviderIcon1Props) {
  const isGooglePay = type === "Google Pay";
  return (
    <div className={className || "bg-[white] border border-[rgba(108,132,157,0.18)] border-solid relative rounded-[32px] size-[26px]"} id={isGooglePay ? "node-114_12726" : "node-114_12714"}>
      <div className={`absolute ${isGooglePay ? "left-[4px] mix-blend-darken size-[16px] top-[4px]" : "left-[5px] size-[14px] top-[5px]"}`} id={isGooglePay ? "node-114_12727" : "node-114_12715"} data-name="Image">
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <img alt="" className={`absolute max-w-none ${isGooglePay ? "left-[-15.64%] size-[131.28%] top-[-15.64%]" : "h-[131.29%] left-0 top-0 w-full"}`} src={isGooglePay ? imgImage : imgImage3} />
        </div>
      </div>
    </div>
  );
}

type DeliveryProps = {
  className?: string;
  type?: ">1 delivery type";
};

function Delivery({ className, type = ">1 delivery type" }: DeliveryProps) {
  return (
    <div className={className || "content-stretch drop-shadow-[0px_0.5px_8px_rgba(25,40,57,0.02)] flex flex-col items-start overflow-clip relative rounded-[12px] w-[343px]"} data-node-id="305:5462">
      <div className="bg-[white] content-stretch flex items-center justify-between overflow-clip px-[16px] py-[12px] relative shrink-0 w-full" data-node-id="305:5418" data-name="Address Card">
        <div className="content-stretch flex flex-[1_0_0] gap-[16px] items-start min-w-px pr-[8px] relative" data-node-id="305:5420" data-name="Icon">
          <div className="h-[18px] relative shrink-0 w-[16px]" data-node-id="305:5421" data-name="Pad">
            <div className="absolute left-0 size-[16px] top-[2px]" data-node-id="305:5422" data-name="Address icons">
              <div className="-translate-x-1/2 absolute h-[15px] left-1/2 top-0 w-[14px]" data-node-id="I305:5422;3977:39988;38:16024" data-name="Icon">
                <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgIcon} />
              </div>
            </div>
          </div>
          <div className="[word-break:break-word] content-stretch flex flex-[1_0_0] flex-col gap-[6px] items-start justify-center min-w-px relative text-[13px] tracking-[0px] whitespace-nowrap" data-node-id="305:5423" data-name="Text">
            <p className="font-['Inter'] font-semibold leading-[18px] min-w-full overflow-hidden relative shrink-0 text-[color:#192839] text-ellipsis w-[min-content]" data-node-id="305:5424">
              5th Floor, Razorpay Arena Office, Adugodi, Koramangala, Bangalore - 560012. Karnataka, India
            </p>
            <p className="font-['Inter'] font-normal leading-[0] not-italic overflow-hidden relative shrink-0 text-[color:#40566d] text-ellipsis" data-node-id="305:5425">
              <span className="font-['Inter'] font-normal leading-[18px]">{`Viraj Duvedi, 9866743121 `}</span>
              <span className="font-['Inter'] font-normal leading-[18px] text-[rgba(108,132,157,0.32)]">•</span>
              <span className="font-['Inter'] font-normal leading-[18px]">{` Office`}</span>
            </p>
          </div>
        </div>
        <div className="overflow-clip relative shrink-0 size-[16px]" data-node-id="305:5426" data-name="arrow-right">
          <div className="absolute inset-[23.49%_33.33%_23.48%_34.26%]" data-node-id="I305:5426;65:835" data-name="Vector">
            <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgVector} />
          </div>
        </div>
      </div>
      <div className="bg-white border-[rgba(108,132,157,0.18)] border-solid border-t content-stretch flex flex-col gap-[12px] items-start pl-[16px] py-[12px] relative shrink-0 w-full" data-node-id="305:5427">
        <div className="content-stretch flex flex-col gap-[12px] items-start relative shrink-0 w-full" data-node-id="305:5428" data-name="Top">
          <div className="content-stretch flex gap-[16px] items-center relative shrink-0" data-node-id="305:5429" data-name="Top">
            <div className="content-stretch flex gap-[16px] items-center justify-center relative shrink-0" data-node-id="305:5431">
              <div className="relative shrink-0 size-[16px]" data-node-id="305:5432" data-name="Delivery">
                <div className="absolute h-[13px] left-0 top-[2px] w-[16px]" data-node-id="I305:5432;3977:59986;47:50982" data-name="Icon">
                  <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgIcon1} />
                </div>
              </div>
              <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] relative shrink-0 text-[13px] text-[color:#40566d] tracking-[0px] whitespace-nowrap" data-node-id="305:5433">
                <p className="leading-[18px]">Delivery options</p>
              </div>
            </div>
          </div>
        </div>
        <div className="content-stretch flex gap-[8px] items-start px-[32px] relative shrink-0 w-full" data-node-id="305:5435" data-name="Delivery ooptions">
          <div className="border-2 border-[rgba(48,94,255,0.18)] border-solid content-stretch flex flex-col items-start relative rounded-[8px] shrink-0" data-node-id="305:5436" data-name="Delivery options">
            <div className="bg-[white] border border-[#305eff] border-solid content-stretch flex flex-col gap-[6px] items-center justify-center overflow-clip p-[8px] relative rounded-[8px] shrink-0 w-full" data-node-id="305:5437" data-name="Delivery options">
              <div className="content-stretch flex gap-[8px] items-start relative shrink-0" data-node-id="305:5438" data-name="Top">
                <div className="content-stretch flex items-center relative rounded-tl-[12px] rounded-tr-[12px] shrink-0" data-node-id="305:5439" data-name="Login">
                  <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] overflow-hidden relative shrink-0 text-[13px] text-[color:#192839] text-ellipsis tracking-[0px] whitespace-nowrap" data-node-id="305:5440">
                    <p className="leading-[18px] overflow-hidden text-ellipsis">Thu, Jul 18</p>
                  </div>
                </div>
                <div className="content-stretch flex h-[18px] items-center justify-center px-[4px] py-px relative rounded-[4px] shrink-0" data-node-id="305:5443" data-name="Cost">
                  <p className="[word-break:break-word] font-['Inter'] font-semibold leading-[17px] relative shrink-0 text-[#006c36] text-[length:12px] tracking-[-0.156px] whitespace-nowrap" data-node-id="305:5444">
                    FREE
                  </p>
                </div>
              </div>
            </div>
          </div>
          <div className="content-stretch flex flex-col items-start relative rounded-[8px] shrink-0" data-node-id="305:5446" data-name="Delivery options">
            <div className="bg-[white] border border-[#cbd5e2] border-solid content-stretch flex flex-col gap-[6px] items-center justify-center overflow-clip p-[8px] relative rounded-[8px] shrink-0" data-node-id="305:5447" data-name="Delivery options">
              <div className="content-stretch flex gap-[8px] items-start relative shrink-0" data-node-id="305:5448" data-name="Top">
                <div className="content-stretch flex items-center relative rounded-tl-[12px] rounded-tr-[12px] shrink-0" data-node-id="305:5449" data-name="Login">
                  <div className="[word-break:break-word] flex flex-col font-['Inter'] font-normal justify-center leading-[0] overflow-hidden relative shrink-0 text-[13px] text-[color:#40566d] text-ellipsis tracking-[0px] whitespace-nowrap" data-node-id="305:5450">
                    <p className="leading-[18px] overflow-hidden text-ellipsis">Tue, Jul 16</p>
                  </div>
                </div>
                <div className="bg-[#2950da] content-stretch flex h-[18px] items-start pt-[2px] px-[6px] relative rounded-[4px] shrink-0" data-node-id="305:5453" data-name="Cost">
                  <p className="[word-break:break-word] font-['Inter'] font-semibold leading-[14px] relative shrink-0 text-[length:10px] text-white tracking-[0px] whitespace-nowrap" data-node-id="I305:5453;2034:19043">
                    ₹129
                  </p>
                </div>
              </div>
            </div>
          </div>
          <div className="content-stretch flex flex-col items-start relative rounded-[8px] shrink-0" data-node-id="458:4903" data-name="Delivery options">
            <div className="bg-[white] border border-[#cbd5e2] border-solid content-stretch flex flex-col gap-[6px] items-center justify-center overflow-clip p-[8px] relative rounded-[8px] shrink-0" data-node-id="458:4904" data-name="Delivery options">
              <div className="content-stretch flex gap-[8px] items-start relative shrink-0" data-node-id="458:4905" data-name="Top">
                <div className="content-stretch flex items-center relative rounded-tl-[12px] rounded-tr-[12px] shrink-0" data-node-id="458:4906" data-name="Login">
                  <div className="[word-break:break-word] flex flex-col font-['Inter'] font-normal justify-center leading-[0] overflow-hidden relative shrink-0 text-[13px] text-[color:#40566d] text-ellipsis tracking-[0px] whitespace-nowrap" data-node-id="458:4907">
                    <p className="leading-[18px] overflow-hidden text-ellipsis">Wed, Jul 16</p>
                  </div>
                </div>
                <div className="bg-[var(--checkout-surface-blue,#2950da)] content-stretch flex h-[18px] items-start pt-[2px] px-[6px] relative rounded-[4px] shrink-0" data-node-id="458:4910" data-name="Cost">
                  <p className="[word-break:break-word] font-['Inter'] font-semibold leading-[14px] relative shrink-0 text-[length:10px] text-white tracking-[0px] whitespace-nowrap" data-node-id="I458:4910;2034:19043">
                    ₹129
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

type CouponsProps = {
  className?: string;
  type?: "1";
};

function Coupons({ className, type = "1" }: CouponsProps) {
  return (
    <div className={className || "content-stretch drop-shadow-[0px_0.5px_8px_rgba(25,40,57,0.02)] flex flex-col items-start overflow-clip relative rounded-[12px] w-[343px]"} data-node-id="305:5246">
      <div className="bg-white content-stretch flex items-center justify-center overflow-clip pl-[16px] py-[12px] relative shrink-0 w-full" data-node-id="305:5202" data-name="Coupons">
        <div className="content-stretch flex flex-[1_0_0] items-center min-w-px relative" data-node-id="305:5203" data-name="Body">
          <div className="content-stretch flex flex-[1_0_0] gap-[16px] items-center min-w-px relative" data-node-id="305:5204" data-name="LHS">
            <div className="relative shrink-0 size-[15.959px]" data-node-id="305:5205" data-name="Star glass">
              <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgStarGlass} />
              <div className="absolute left-[3.4px] size-[9.063px] top-[3.45px]" data-node-id="305:5213" data-name="chunk/checkmark">
                <div className="absolute inset-[18.56%_9.19%_21.5%_9.19%]" data-node-id="I305:5213;43:50041" data-name="Icon">
                  <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgIcon2} />
                </div>
              </div>
            </div>
            <div className="content-stretch flex flex-[1_0_0] flex-col gap-[4px] items-start min-w-px relative" data-node-id="305:5214" data-name="Text">
              <div className="[word-break:break-word] flex flex-col font-['Inter'] font-semibold justify-center leading-[0] min-w-full overflow-hidden relative shrink-0 text-[13px] text-[color:#192839] text-ellipsis tracking-[0px] w-[min-content] whitespace-nowrap" data-node-id="305:5215">
                <p className="leading-[18px] overflow-hidden text-ellipsis">Save ₹400 with BINGE50</p>
              </div>
              <div className="content-stretch flex items-center relative shrink-0" data-node-id="305:5216" data-name="Frame">
                <div className="[word-break:break-word] flex flex-col font-['Inter'] font-normal justify-center leading-[0] relative shrink-0 text-[13px] text-[color:#40566d] tracking-[0px] whitespace-nowrap" data-node-id="305:5217">
                  <p className="leading-[18px]">{`View all coupons & offers`}</p>
                </div>
                <div className="overflow-clip relative shrink-0 size-[16px]" data-node-id="305:5218" data-name="arrow-right">
                  <div className="absolute inset-[23.49%_33.33%_23.48%_34.26%]" data-node-id="I305:5218;65:835" data-name="Vector">
                    <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgVector} />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="flex flex-row items-center self-stretch">
          <div className="content-stretch flex h-full items-center px-[16px] py-[4px] relative rounded-[8px] shrink-0" data-node-id="305:5219" data-name="Apply">
            <div className="[word-break:break-word] flex flex-col font-['Inter'] font-semibold justify-center leading-[0] relative shrink-0 text-[13px] text-[color:var(--checkout-surface-blue,#2950da)] text-center tracking-[0px] whitespace-nowrap" data-node-id="305:5220">
              <p className="leading-[18px]">Apply</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

type OrderSummaryProps = {
  className?: string;
  noOfItems?: "5";
};

function OrderSummary({ className, noOfItems = "5" }: OrderSummaryProps) {
  return (
    <div className={className || "bg-[#e6ecfc] content-stretch flex flex-col items-start overflow-clip relative rounded-[12px] shadow-[0px_0.5px_16px_0px_rgba(25,40,57,0.02)] w-[343px]"} data-node-id="305:6447">
      <div className="bg-white content-stretch flex flex-col gap-[12px] items-start px-[16px] py-[12px] relative rounded-bl-[12px] rounded-br-[12px] shrink-0 w-full" data-node-id="571:4467">
        <div className="content-stretch flex flex-col gap-[8px] items-start relative shrink-0 w-full" data-node-id="305:6448">
          <div className="content-stretch flex flex-col items-start relative shrink-0 w-full" data-node-id="305:6449" data-name="Title">
            <div className="content-stretch flex items-center justify-between relative shrink-0 w-full" data-node-id="305:6450" data-name="Frame">
              <div className="content-stretch flex items-center relative shrink-0" data-node-id="305:6451">
                <div className="[word-break:break-word] content-stretch flex gap-[4px] items-center relative shrink-0 w-[253.5px] whitespace-nowrap" data-node-id="305:6452" data-name="LHS">
                  <p className="font-['Inter'] font-medium leading-[20px] not-italic relative shrink-0 text-[13px] text-[color:#40566d]" data-node-id="305:6453">{`Order Summary `}</p>
                  <div className="flex flex-col font-['Inter'] font-medium justify-center leading-[0] relative shrink-0 text-[color:#768ea7] text-[length:12px] tracking-[-0.156px]" data-node-id="305:6454">
                    <p className="leading-[17px]">•</p>
                  </div>
                  <div className="flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[11px] text-[color:#768ea7]" data-node-id="305:6455">
                    <p className="leading-[18px]">6 Items</p>
                  </div>
                </div>
              </div>
              <div className="overflow-clip relative shrink-0 size-[16px]" data-node-id="305:6456" data-name="arrow-right">
                <div className="absolute inset-[23.49%_33.33%_23.48%_34.26%]" data-node-id="I305:6456;65:835" data-name="Vector">
                  <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgVector} />
                </div>
              </div>
            </div>
          </div>
          <div className="content-stretch flex items-center justify-between relative shrink-0 w-full" data-node-id="305:6457" data-name="+Price">
            <div className="content-stretch flex items-start relative shrink-0" data-node-id="305:6458" data-name="Frame">
              <div className="bg-[white] border-[1.114px] border-[rgba(108,132,157,0.18)] border-solid mr-[-7.459px] overflow-clip relative rounded-[32px] shrink-0 size-[40px]" data-node-id="305:6459" data-name="Frame">
                <div className="-translate-x-1/2 -translate-y-1/2 absolute h-[27.843px] left-[calc(50%+0.21px)] top-[calc(50%+0.05px)] w-[24.832px]" data-node-id="305:6460" data-name="Image">
                  <div className="absolute inset-0 overflow-hidden pointer-events-none">
                    <img alt="" className="absolute h-full left-[-45.77%] max-w-none top-0 w-[179.41%]" src={imgImage4} />
                  </div>
                </div>
              </div>
              <div className="bg-[white] border-[1.114px] border-[rgba(108,132,157,0.18)] border-solid mr-[-7.459px] overflow-clip relative rounded-[32px] shrink-0 size-[40px]" data-node-id="305:6461" data-name="Frame">
                <div className="-translate-x-1/2 -translate-y-1/2 absolute left-[calc(50%+0.05px)] size-[23.389px] top-[calc(50%+0.05px)]" data-node-id="305:6462" data-name="Image">
                  <img alt="" className="absolute inset-0 max-w-none object-cover pointer-events-none size-full" src={imgImage5} />
                </div>
              </div>
              <div className="bg-[white] border-[1.114px] border-[rgba(108,132,157,0.18)] border-solid mr-[-7.459px] overflow-clip relative rounded-[32px] shrink-0 size-[40px]" data-node-id="305:6463" data-name="Frame">
                <div className="-translate-x-1/2 -translate-y-1/2 absolute h-[30.628px] left-1/2 top-[calc(50%-0.79px)] w-[29.976px]" data-node-id="305:6464" data-name="Image">
                  <div className="absolute inset-0 overflow-hidden pointer-events-none">
                    <img alt="" className="absolute h-[99.74%] left-[-19.57%] max-w-none top-0 w-[139.13%]" src={imgImage6} />
                  </div>
                </div>
              </div>
              <div className="bg-[white] border-[1.114px] border-[rgba(108,132,157,0.18)] border-solid mr-[-7.459px] overflow-clip relative rounded-[32px] shrink-0 size-[40px]" data-node-id="305:6465" data-name="Frame">
                <div className="-translate-x-1/2 -translate-y-1/2 absolute left-[calc(50%+0.05px)] size-[27.843px] top-[calc(50%+0.05px)]" data-node-id="305:6466" data-name="Image">
                  <img alt="" className="absolute inset-0 max-w-none object-cover pointer-events-none size-full" src={imgImage7} />
                </div>
              </div>
              <div className="bg-[white] border-[1.114px] border-[rgba(108,132,157,0.18)] border-solid overflow-clip relative rounded-[32px] shrink-0 size-[40px]" data-node-id="305:6467" data-name="Frame">
                <div className="-translate-x-1/2 -translate-y-1/2 absolute h-[4.455px] left-[calc(50%+0.05px)] top-[calc(50%+0.05px)] w-[15.592px]" data-node-id="305:6468" data-name="Frame">
                  <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgFrame} />
                </div>
              </div>
            </div>
            <div className="[word-break:break-word] content-stretch flex flex-col gap-[4px] items-end relative shrink-0 w-[89px] whitespace-nowrap" data-node-id="305:6472">
              <div className="content-stretch flex gap-[4px] items-center justify-end leading-[0] relative shrink-0 tracking-[0px] w-full" data-node-id="305:6473">
                <div className="flex flex-col font-['Inter'] font-normal justify-center relative shrink-0 text-[11px] text-[color:#768ea7]" data-node-id="305:6474">
                  <p className="[text-decoration-skip-ink:none] [text-underline-position:from-font] decoration-from-font decoration-solid leading-[18px] line-through">₹4560</p>
                </div>
                <div className="flex flex-col font-['Inter'] font-semibold justify-center relative shrink-0 text-[14px] text-[color:#192839]" data-node-id="305:6475">
                  <p className="leading-[18px]">₹4560</p>
                </div>
              </div>
              <p className="font-['Inter'] font-medium leading-[18px] not-italic relative shrink-0 text-[11px] text-[color:#006c36]" data-node-id="305:6476">
                Saved ₹100
              </p>
            </div>
          </div>
        </div>
        <div className="content-stretch flex gap-[12px] items-start pt-[4px] relative shrink-0 w-full" data-node-id="305:6479">
          <div className="bg-[#f8fafc] border border-[#cbd5e2] border-solid content-stretch flex gap-[6px] h-[34px] items-center px-[8px] relative rounded-[8px] shrink-0" data-node-id="305:6480" data-name="Pills">
            <div className="relative rounded-[27.991px] shrink-0 size-[12px]" data-node-id="305:6563" data-name="Coupon icon">
              <div className="-translate-x-1/2 -translate-y-1/2 absolute left-1/2 size-[11.663px] top-1/2" data-node-id="305:6564" data-name="chunk/circle-checkmark">
                <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgChunkCircleCheckmark} />
              </div>
            </div>
            <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] overflow-hidden relative shrink-0 text-[11px] text-[color:#40566d] text-ellipsis tracking-[0px] whitespace-nowrap" data-node-id="305:6483">
              <p className="leading-[18px] overflow-hidden text-ellipsis">GSTIN 22AAAAA0000A1Z5</p>
            </div>
          </div>
          <div className="bg-[#f8fafc] border border-[#cbd5e2] border-solid content-stretch flex gap-[6px] h-[34px] items-center px-[8px] relative rounded-[8px] shrink-0" data-node-id="305:6484" data-name="Pills">
            <div className="relative rounded-[27.991px] shrink-0 size-[12px]" data-node-id="305:6485" data-name="Coupon icon">
              <div className="-translate-x-1/2 -translate-y-1/2 absolute left-1/2 size-[11.663px] top-1/2" data-node-id="305:6486" data-name="chunk/scribble">
                <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgChunkScribble} />
              </div>
            </div>
            <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] overflow-hidden relative shrink-0 text-[11px] text-[color:#40566d] text-ellipsis tracking-[0px] whitespace-nowrap" data-node-id="305:6487">
              <p className="[text-decoration-skip-ink:none] decoration-[10%] decoration-dotted leading-[18px] overflow-hidden text-ellipsis underline">Please leave the pa...</p>
            </div>
          </div>
        </div>
      </div>
      <div className="bg-[#e6ecfc] content-stretch flex flex-col gap-[8px] items-start px-[16px] py-[8px] relative rounded-bl-[12px] rounded-br-[12px] shrink-0 w-[343px]" data-node-id="571:4752" data-name="Coupon Widget">
        <div className="content-stretch flex h-[20px] items-center relative shrink-0 w-full" data-node-id="571:4753" data-name="Body">
          <div className="content-stretch flex gap-[8px] items-center relative shrink-0 w-[312px]" data-node-id="571:4754">
            <div className="overflow-clip relative shrink-0 size-[16.097px]" data-node-id="571:4755" data-name="Offer">
              <div className="absolute inset-[8.33%]" data-node-id="571:4756" data-name="Glyph">
                <div className="-translate-x-1/2 -translate-y-1/2 absolute contents left-1/2 top-1/2" data-node-id="571:4757">
                  <div className="absolute contents left-0 top-0" data-node-id="571:4758">
                    <div className="absolute contents left-0 top-0" data-node-id="571:4759">
                      <div className="absolute left-0 size-[13.414px] top-0" data-node-id="571:4760">
                        <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgEllipse2122} />
                      </div>
                      <div className="absolute left-0 size-[13.414px] top-0" data-node-id="571:4761">
                        <div className="absolute bottom-0 left-1/2 right-0 top-0">
                          <img alt="" className="block max-w-none size-full" src={imgEllipse2123} />
                        </div>
                      </div>
                    </div>
                    <div className="absolute contents left-[1.29px] top-[1.29px]" data-node-id="571:4762">
                      <div className="absolute contents left-[1.29px] top-[1.29px]" data-node-id="571:4763">
                        <div className="absolute flex items-center justify-center left-[1.29px] size-[10.838px] top-[1.29px]">
                          <div className="-scale-y-100 flex-none rotate-180">
                            <div className="relative size-[10.838px]" data-node-id="571:4764">
                              <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgEllipse2124} />
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="absolute contents left-[4.09px] top-[1.69px]" data-node-id="571:4765">
                    <div className="absolute contents left-[4.42px] top-[4.12px]" data-node-id="571:4766">
                      <div className="absolute contents left-[4.42px] top-[4.12px]" data-node-id="571:4767">
                        <div className="absolute h-[6.986px] left-[4.54px] top-[4.12px] w-[4.887px]" data-node-id="571:4768" data-name="₹">
                          <img alt="" className="absolute block inset-0 max-w-none size-full" src={img} />
                        </div>
                        <div className="absolute h-[6.6px] left-[4.42px] top-[4.5px] w-[4.454px]" data-node-id="571:4769" data-name="₹">
                          <img alt="" className="absolute block inset-0 max-w-none size-full" src={img1} />
                        </div>
                      </div>
                    </div>
                    <div className="absolute inset-[12.58%_27.87%_64.97%_30.46%]" data-node-id="571:4770">
                      <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgGroup1321316150} />
                    </div>
                  </div>
                  <div className="absolute h-[10.838px] left-[1.24px] top-[1.33px] w-[5.768px]" data-node-id="571:4773" data-name="Subtract">
                    <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgSubtract} />
                  </div>
                  <div className="absolute flex h-[10.838px] items-center justify-center left-[6.52px] top-[1.33px] w-[5.644px]">
                    <div className="-scale-y-100 flex-none rotate-180">
                      <div className="h-[10.838px] relative w-[5.644px]" data-node-id="571:4776" data-name="Subtract">
                        <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgSubtract1} />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <div className="-translate-x-1/2 -translate-y-1/2 absolute left-1/2 size-[15.704px] top-1/2" data-node-id="571:4779" data-name="Glyph">
                <div className="-translate-x-1/2 -translate-y-1/2 absolute contents left-1/2 top-1/2" data-node-id="571:4780">
                  <div className="absolute contents left-0 top-0" data-node-id="571:4781">
                    <div className="absolute left-0 size-[15.704px] top-0" data-node-id="571:4782">
                      <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgGroup1321316133} />
                    </div>
                    <div className="absolute contents left-[1.51px] top-[1.51px]" data-node-id="571:4785">
                      <div className="absolute flex items-center justify-center left-[1.51px] size-[12.688px] top-[1.51px]">
                        <div className="-scale-y-100 flex-none rotate-180">
                          <div className="relative size-[12.688px]" data-node-id="571:4786">
                            <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgGroup1321316135} />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="absolute contents left-[4.78px] top-[1.98px]" data-node-id="571:4788">
                    <div className="absolute contents left-[5.17px] top-[4.82px]" data-node-id="571:4789">
                      <div className="absolute h-[8.178px] left-[5.17px] top-[4.82px] w-[5.867px]" data-node-id="571:4790">
                        <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgGroup1321316146} />
                      </div>
                    </div>
                    <div className="absolute inset-[12.58%_27.87%_64.97%_30.46%]" data-node-id="571:4793">
                      <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgGroup1321316151} />
                    </div>
                  </div>
                  <div className="absolute h-[12.688px] left-[1.46px] top-[1.56px] w-[6.747px]" data-node-id="571:4796" data-name="Subtract">
                    <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgSubtract2} />
                  </div>
                  <div className="absolute flex h-[12.688px] items-center justify-center left-[7.64px] top-[1.56px] w-[6.591px]">
                    <div className="-scale-y-100 flex-none rotate-180">
                      <div className="h-[12.688px] relative w-[6.591px]" data-node-id="571:4799" data-name="Subtract">
                        <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgSubtract3} />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div className="h-[20px] overflow-clip relative shrink-0 w-[272px]" data-node-id="571:4802" data-name="Animation 1 liner">
              <div className="absolute content-stretch flex flex-col h-[20px] items-start justify-center left-0 top-0" data-node-id="571:4803" data-name="Component 26/1">
                <div className="content-stretch flex items-center relative shrink-0" data-node-id="571:4804">
                  <div className="content-stretch flex items-center relative shrink-0" data-node-id="571:4805">
                    <p className="[word-break:break-word] font-['Inter'] font-medium leading-[0] not-italic relative shrink-0 text-[0px] text-[color:#192839] whitespace-nowrap" data-node-id="571:4806">
                      <span className="leading-[20px] text-[11px]">{`Razorpay `}</span>
                      <span className="[text-decoration-skip-ink:none] decoration-[10%] decoration-dotted leading-[20px] text-[11px] underline">Money Back Promise</span>
                      <span className="leading-[20px] text-[11px]">{` included`}</span>
                    </p>
                  </div>
                </div>
              </div>
              <div className="absolute content-stretch flex flex-col h-[20px] items-start justify-center left-0 top-[110px]" data-node-id="571:4807" data-name="Component 26/3">
                <div className="content-stretch flex items-center relative shrink-0" data-node-id="I571:4807;7784:20662">
                  <div className="content-stretch flex items-center relative shrink-0" data-node-id="I571:4807;7784:20663">
                    <p className="[word-break:break-word] font-['Inter'] font-medium leading-[20px] not-italic relative shrink-0 text-[14px] text-[color:#192839] whitespace-nowrap" data-node-id="I571:4807;7784:20664">{`Money Back Promise at ₹100 `}</p>
                  </div>
                </div>
              </div>
              <div className="absolute content-stretch flex flex-col items-start justify-center left-0 top-[56px]" data-node-id="571:4808" data-name="Component 26/2">
                <div className="content-stretch flex items-center relative shrink-0" data-node-id="I571:4808;7784:20658">
                  <div className="content-stretch flex items-center relative shrink-0" data-node-id="I571:4808;7784:20659">
                    <p className="[word-break:break-word] font-['Inter'] font-medium leading-[18px] not-italic relative shrink-0 text-[14px] text-[color:#192839] whitespace-nowrap" data-node-id="I571:4808;7784:20660">
                      Powered by Razorpay Club
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

type RtbIconProps = {
  className?: string;
  size?: "16" | "24";
};

function RtbIcon({ className, size = "16" }: RtbIconProps) {
  const is16 = size === "16";
  const is24 = size === "24";
  return (
    <div className={className || `relative ${is24 ? "overflow-clip size-[24px]" : "size-[16px]"}`} id={is24 ? "node-5_8632" : "node-5_8629"}>
      {is16 && (
        <>
          <div className="-translate-x-1/2 -translate-y-1/2 absolute h-[16px] left-1/2 top-1/2 w-[12.5px]" data-node-id="5:8630" data-name="Shield">
            <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgShield} />
          </div>
          <div className="-translate-x-1/2 -translate-y-1/2 absolute h-[8px] left-1/2 top-[calc(50%-1.18px)] w-[7px]" data-node-id="5:8631" data-name="RZP logo">
            <div className="absolute inset-[-21.86%_-24.98%]">
              <img alt="" className="block max-w-none size-full" src={imgRzpLogo} />
            </div>
          </div>
        </>
      )}
      {is24 && (
        <div className="-translate-x-1/2 -translate-y-1/2 absolute h-[20px] left-1/2 top-1/2 w-[15.738px]" data-node-id="5:8633" data-name="RTB logo">
          <div className="absolute inset-[-1.25%_-1.67%_-1.25%_0]">
            <img alt="" className="block max-w-none size-full" src={imgRtbLogo} />
          </div>
        </div>
      )}
    </div>
  );
}

function PaymentMethods({ config = defaultConfig }: { config?: CardConfig }) {
  const cfg = clamp(config);
  const isHighlighted = (id: CardId) => cfg.highlight?.cardId === id;
  const highlightFor = (id: CardId) =>
    isHighlighted(id) ? HIGHLIGHT_COLOR_HEX[cfg.highlight!.color] : undefined;
  // Fill the card background with the highlight color. Returns undefined when
  // the card isn't selected, so the existing white/transparent bg stays.
  const highlightStyle = (id: CardId): React.CSSProperties | undefined => {
    const c = highlightFor(id);
    return c ? { backgroundColor: c, borderColor: c } : undefined;
  };
  // For UPI's lavender embedded-providers area: light-gray when card=black, light-green when card=green.
  const upiTintStyle: React.CSSProperties | undefined = isHighlighted('upi')
    ? { backgroundColor: HIGHLIGHT_LIGHT_HEX[cfg.highlight!.color] }
    : undefined;
  const highlightDataAttr = (id: CardId): string | undefined =>
    isHighlighted(id) ? cfg.highlight!.color : undefined;

  // ─── Expand / collapse state for UPI and Netbanking ────────────────────
  // UPI starts expanded (shows embedded providers); Netbanking starts collapsed.
  const [upiExpanded, setUpiExpanded] = useState(true);
  const [netbankingExpanded, setNetbankingExpanded] = useState(false);
  // Offset for cards below UPI: 0 if UPI is open (default), -EXPANDED_DELTA if collapsed.
  const upiCollapseOffset = upiExpanded ? 0 : -EXPANDED_DELTA;
  // Offset for cards below Netbanking: 0 if collapsed (default), +EXPANDED_DELTA if expanded.
  const nbExpandOffset = netbankingExpanded ? EXPANDED_DELTA : 0;
  // Per-card top positions, recomputed whenever either state flips.
  // Cards and EMI each carry a 2-line subtext, so cards below them shift
  // down by WRAP_DELTA per wrapping card above.
  const cardTops = {
    cards: 225.72 + upiCollapseOffset,
    netbanking: 308.56 + upiCollapseOffset + WRAP_DELTA,
    emi: 386.87 + upiCollapseOffset + nbExpandOffset + WRAP_DELTA,
    cod: 470.56 + upiCollapseOffset + nbExpandOffset + WRAP_DELTA * 2,
  };
  // Badges hover 4px above their card.
  const badgeTops = {
    cards: cardTops.cards - 4,
    netbanking: cardTops.netbanking - 4,
    emi: cardTops.emi - 4,
    cod: cardTops.cod - 4,
  };
  // Container height: base 514 + expansion deltas + 2 wrapping cards (Cards & EMI).
  const containerHeight = 514 + nbExpandOffset + upiCollapseOffset + WRAP_DELTA * 2;
  return (
    <div className="overflow-clip relative rounded-[12px] size-full" data-node-id="3612:15568" style={{ backgroundImage: "linear-gradient(90deg, rgb(41, 80, 218) 0%, rgb(41, 80, 218) 100%), linear-gradient(90deg, rgb(255, 255, 255) 0%, rgb(255, 255, 255) 100%)" }} data-name="Long" data-price-mode={cfg.priceMode} data-highlight-card={cfg.highlight?.cardId} data-highlight-color-global={cfg.highlight?.color}>
      <div className="absolute content-stretch flex flex-col h-[1497px] items-start left-0 top-[-731.28px] w-[375px]" data-node-id="3612:15569" data-name="Container">
        <div className="content-stretch flex h-[40px] items-end relative shrink-0 w-full" data-node-id="3612:15570" data-name="Status bar">
          <div className="content-stretch flex flex-[1_0_0] h-[40px] items-center justify-between min-w-px px-[16px] relative" data-node-id="I3612:15570;266:1499" data-name="Status">
            <div className="content-stretch flex gap-[8px] h-full items-center relative shrink-0 w-[128px]" data-node-id="I3612:15570;266:1499;266:1640" data-name="Time & Date">
              <div className="[word-break:break-word] flex flex-col font-['Inter'] font-normal font-normal justify-center leading-[0] relative shrink-0 text-[14px] text-[color:white] tracking-[0.25px] whitespace-nowrap" data-node-id="I3612:15570;266:1499;266:1641" style={{ fontVariationSettings: '"wdth" 100' }}>
                <p className="leading-[20px]">9:30</p>
              </div>
            </div>
            <div className="content-stretch flex items-center justify-end relative shrink-0" data-node-id="I3612:15570;266:1499;266:1643" data-name="Status Icons">
              <div className="content-stretch flex items-start relative shrink-0" data-node-id="I3612:15570;266:1499;266:1644" data-name="Wi-Fi Network">
                <div className="mr-[-2px] overflow-clip relative shrink-0 size-[16px]" data-node-id="I3612:15570;266:1499;266:1645" data-name="Wifi">
                  <div className="absolute inset-[18.5%_4.17%_16.67%_4.17%]" data-node-id="I3612:15570;266:1499;266:1645;346:8257" data-name="Vector">
                    <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgVector1} />
                  </div>
                </div>
                <div className="overflow-clip relative shrink-0 size-[16px]" data-node-id="I3612:15570;266:1499;266:1646" data-name="Signal">
                  <div className="absolute inset-[8.33%]" data-node-id="I3612:15570;266:1499;266:1646;339:8061" data-name="Vector">
                    <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgVector2} />
                  </div>
                </div>
              </div>
              <div className="content-stretch flex gap-[2px] h-[52px] items-center relative shrink-0" data-node-id="I3612:15570;266:1499;266:1647" data-name="Battery">
                <div className="overflow-clip relative shrink-0 size-[16px]" data-node-id="I3612:15570;266:1499;266:1648" data-name="Battery">
                  <div className="-translate-x-1/2 -translate-y-1/2 absolute h-[14.167px] left-1/2 top-1/2 w-[8.5px]" data-node-id="I3612:15570;266:1499;266:1648;348:8871" data-name="Base">
                    <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgBase} />
                  </div>
                </div>
              </div>
            </div>
            <div className="-translate-x-1/2 absolute left-1/2 size-[24px] top-[8px]" data-node-id="I3612:15570;266:1499;266:1650" data-name="Camera">
              <div className="-translate-x-1/2 -translate-y-1/2 absolute bg-[var(--camera,#2e2e2e)] left-1/2 rounded-[100px] size-[24px] top-1/2" data-node-id="I3612:15570;266:1499;266:1651" data-name="Camera" />
            </div>
          </div>
        </div>
        <div className="bg-[#2950da] h-[66px] overflow-clip relative shrink-0 w-full" data-node-id="3612:15571" data-name="Chrome toolbar">
          <div className="-translate-y-1/2 absolute left-[12px] size-[24px] top-1/2" data-node-id="I3612:15571;3:169" data-name="Home">
            <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgHome} />
          </div>
          <div className="absolute inset-[43.94%_87.78%_43.94%_10%]" data-node-id="I3612:15571;3:171" data-name="Spacer - 8px" />
          <div className="absolute bg-[rgba(255,255,255,0.1)] content-stretch flex gap-[8px] items-center left-[44px] px-[11px] py-[9px] right-[84px] rounded-[17px] top-[16px]" data-node-id="I3612:15571;3:172" data-name="Address Field">
            <div className="overflow-clip relative shrink-0 size-[16px]" data-node-id="I3612:15571;3:177" data-name="Lock">
              <div className="absolute h-[11px] left-[4px] top-[3px] w-[8px]" data-node-id="I3612:15571;3:178" data-name="Lock">
                <div className="absolute inset-[-3.18%_0_0_0]">
                  <img alt="" className="block max-w-none size-full" src={imgLock} />
                </div>
              </div>
            </div>
            <div className="flex flex-row items-center self-stretch">
              <div className="[word-break:break-word] content-stretch flex font-['Inter'] font-medium font-medium h-full items-center leading-[0] relative shrink-0 text-[10px] whitespace-nowrap" data-node-id="I3612:15571;3:174" data-name="Address">
                <div className="flex flex-col justify-center relative shrink-0 text-white" data-node-id="I3612:15571;3:175" style={{ fontVariationSettings: '"wdth" 100' }}>
                  <p className="leading-[13px]">Razorpay.com</p>
                </div>
                <div className="flex flex-col justify-center relative shrink-0 text-[rgba(255,255,255,0.6)]" data-node-id="I3612:15571;3:176" style={{ fontVariationSettings: '"wdth" 100' }}>
                  <p className="leading-[13px]">/Viraj</p>
                </div>
              </div>
            </div>
          </div>
          <div className="absolute inset-[43.94%_18.89%_43.94%_76.67%]" data-node-id="I3612:15571;3:181" data-name="Spacer -  16px" />
          <div className="-translate-y-1/2 absolute overflow-clip right-[52px] size-[16px] top-1/2" data-node-id="I3612:15571;3:182" data-name="Tabs">
            <div className="absolute border-[1.5px] border-solid border-white inset-0 rounded-[5px]" data-node-id="I3612:15571;3:183" data-name="Rectangle" />
            <div className="-translate-x-1/2 -translate-y-1/2 [word-break:break-word] absolute flex flex-col font-['Inter'] font-bold font-bold justify-center leading-[0] left-1/2 size-[16px] text-[10px] text-center text-white top-1/2" data-node-id="I3612:15571;3:184" style={{ fontVariationSettings: '"wdth" 100' }}>
              <p className="leading-[normal]">1</p>
            </div>
          </div>
          <div className="absolute inset-[43.94%_10%_43.94%_85.56%]" data-node-id="I3612:15571;3:185" data-name="Spacer -  16px" />
          <div className="-translate-y-1/2 absolute right-[12px] size-[24px] top-1/2" data-node-id="I3612:15571;3:186" data-name="More">
            <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgMore} />
          </div>
        </div>
        <div className="content-stretch flex items-center justify-center overflow-clip pl-[24px] pr-[16px] py-[16px] relative shrink-0 w-full" data-node-id="3612:15572" data-name="Language change">
          <div className="content-stretch flex flex-[1_0_0] gap-[8px] items-center min-w-px relative" data-node-id="3612:15573" data-name="LHS">
            <div className="overflow-clip relative shrink-0 size-[24px]" data-node-id="3612:15574" data-name="arrow-left">
              <div className="absolute inset-[17.59%_16.67%]" data-node-id="I3612:15574;65:825" data-name="Vector">
                <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgVector3} />
              </div>
            </div>
            <div className="content-stretch flex flex-col gap-[4px] items-start justify-center relative shrink-0" data-node-id="3612:15575" data-name="Logos">
              <div className="content-stretch flex gap-[4px] items-center relative shrink-0" data-node-id="I3612:15575;3:3900" data-name="Logo + RTB">
                <div className="h-[27px] relative shrink-0 w-[148.253px]" data-node-id="I3612:15575;294:7539" data-name="mavenshop">
                  <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgMavenshop} />
                </div>
                <RtbIcon className="overflow-clip relative shrink-0 size-[24px]" size="24" />
              </div>
            </div>
          </div>
        </div>
        <div className="bg-[#173087] content-stretch flex flex-col h-[1332px] items-start overflow-clip relative rounded-[12px] shrink-0" data-node-id="3612:15576" data-name="Notification banner">
          <div className="content-stretch flex flex-col items-center justify-center px-[24px] relative rounded-tl-[12px] rounded-tr-[12px] shrink-0 w-[375px]" data-node-id="3612:15577" data-name="Container">
            <div className="content-stretch flex flex-col h-[36px] items-center justify-center overflow-clip px-[24px] py-[8px] relative rounded-tl-[12px] rounded-tr-[12px] shrink-0 w-full" data-node-id="3612:15578" data-name="Banner">
              <div className="content-stretch flex items-center justify-center relative shrink-0 w-full" data-node-id="3612:15579" data-name="Body">
                <div className="[word-break:break-word] flex flex-[1_0_0] flex-col font-['Inter'] font-medium justify-end leading-[0] min-w-px not-italic relative text-[13px] text-center text-white" data-node-id="3612:15580">
                  <p className="leading-[18px]">🪔 Diwali sale Flat 10% Off</p>
                </div>
              </div>
            </div>
          </div>
          <div className="bg-[white] content-stretch flex flex-col h-[1296px] items-start overflow-clip relative rounded-tl-[12px] rounded-tr-[12px] shrink-0" data-node-id="3612:15581" data-name="White">
            <div className="bg-[#f5f5f5] flex-[1_0_0] min-h-px overflow-clip relative rounded-tl-[12px] rounded-tr-[12px] w-[375px]" data-node-id="3612:15582" data-name="Container">
              <div className="absolute content-stretch flex flex-col items-center left-0 py-[16px] top-[-3.29px] w-[375px]" data-node-id="3612:15583">
                <div className="content-stretch flex flex-col gap-[16px] items-center relative shrink-0 w-full" data-node-id="3612:15584">
                  <div className="content-stretch flex flex-col gap-[12px] items-start relative shrink-0 w-[343px]" data-node-id="3612:15585" data-name="Multi ship">
                    <OrderSummary className="bg-[#e6ecfc] content-stretch flex flex-col items-start overflow-clip relative rounded-[12px] shadow-[0px_0.5px_16px_0px_rgba(25,40,57,0.02)] shrink-0 w-[343px]" />
                    <Coupons className="content-stretch drop-shadow-[0px_0.5px_8px_rgba(25,40,57,0.02)] flex flex-col items-start overflow-clip relative rounded-[12px] shrink-0 w-[343px]" />
                    <Delivery className="content-stretch drop-shadow-[0px_0.5px_8px_rgba(25,40,57,0.02)] flex flex-col items-start overflow-clip relative rounded-[12px] shrink-0 w-[343px]" />
                  </div>
                  <div className="content-stretch flex flex-col gap-[16px] items-start pb-[80px] relative shrink-0 w-full" data-node-id="3612:15589" data-name="All options">
                    <div className="content-stretch flex flex-col gap-[12px] items-start px-[16px] relative shrink-0 w-[375px]" data-node-id="3612:15590" data-name="Pad">
                      <p className="[word-break:break-word] font-['Inter'] font-medium leading-[20px] not-italic relative shrink-0 text-[13px] text-[color:#40566d] whitespace-nowrap" data-node-id="3612:15591">
                        Payment offers
                      </p>
                      <div className="content-stretch flex gap-[8px] items-start relative shrink-0 w-full" data-node-id="3612:15592" data-name="Offer options">
                        <div className="bg-gradient-to-r content-stretch flex flex-[1_0_0] from-white gap-[8px] items-center min-w-px pl-[4px] pr-[12px] py-[4px] relative rounded-[32px] to-white" data-node-id="I3612:15592;343:19886" data-name="Pills">
                          <div className="bg-[white] border-[0.5px] border-[rgba(108,132,157,0.18)] border-solid relative rounded-[32px] shrink-0 size-[26px]" data-node-id="I3612:15592;343:19886;314:29919" data-name="Provider Icon">
                            <div className="absolute left-[4.5px] mix-blend-darken size-[16px] top-[4.5px]" data-node-id="I3612:15592;343:19886;314:29919;127:14129" data-name="Image">
                              <div className="absolute inset-0 overflow-hidden pointer-events-none">
                                <img alt="" className="absolute left-[-15.64%] max-w-none size-[131.28%] top-[-15.64%]" src={imgImage} />
                              </div>
                            </div>
                          </div>
                          <div className="[word-break:break-word] flex flex-[1_0_0] flex-col font-['Inter'] font-medium justify-center leading-[0] min-w-px overflow-hidden relative text-[13px] text-[color:black] text-ellipsis tracking-[0px] whitespace-nowrap" data-node-id="I3612:15592;343:19886;314:29920">
                            <p className="leading-[18px] overflow-hidden text-ellipsis">Upto ₹350 off on Google Pay</p>
                          </div>
                        </div>
                        <div className="bg-[white] content-stretch flex gap-[8px] h-[34px] items-center pl-[4px] pr-[12px] py-[4px] relative rounded-[32px] shrink-0" data-node-id="I3612:15592;314:29009" data-name="Offer 2">
                          <div className="content-stretch flex items-center relative shrink-0" data-node-id="I3612:15592;314:29010">
                            <div className="bg-[white] border-[0.5px] border-[rgba(108,132,157,0.18)] border-solid mr-[-12px] relative rounded-[32px] shrink-0 size-[26px]" data-node-id="I3612:15592;314:29011" data-name="Provider Icon">
                              <div className="absolute left-[3.5px] size-[18px] top-[3.5px]" data-node-id="I3612:15592;314:29011;153:13584" data-name="Image">
                                <div className="absolute inset-0 overflow-hidden pointer-events-none">
                                  <img alt="" className="absolute h-full left-0 max-w-none top-0 w-[286.35%]" src={imgImage8} />
                                </div>
                              </div>
                            </div>
                            <div className="bg-[white] border-[0.5px] border-[rgba(108,132,157,0.18)] border-solid mr-[-12px] relative rounded-[32px] shrink-0 size-[26px]" data-node-id="I3612:15592;314:29012" data-name="Provider Icon">
                              <div className="absolute h-[15px] left-[1.5px] top-[5.5px] w-[22px]" data-node-id="I3612:15592;314:29012;133:13489" data-name="Image">
                                <img alt="" className="absolute inset-0 max-w-none object-cover pointer-events-none size-full" src={imgImage2} />
                              </div>
                            </div>
                            <div className="bg-[white] border-[0.5px] border-[rgba(108,132,157,0.18)] border-solid relative rounded-[32px] shrink-0 size-[26px]" data-node-id="I3612:15592;314:29013" data-name="Provider Icon">
                              <div className="-translate-x-1/2 -translate-y-1/2 [word-break:break-word] absolute flex flex-col font-['Inter'] font-semibold h-[9px] justify-center leading-[0] left-[12.5px] not-italic text-[10px] text-[color:#40566d] text-center top-[13px] w-[16px]" data-node-id="I3612:15592;314:29013;14577:41571">
                                <p className="leading-[14px]">+1</p>
                              </div>
                            </div>
                          </div>
                          <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic overflow-hidden relative shrink-0 text-[#2950da] text-[13px] text-ellipsis whitespace-nowrap" data-node-id="I3612:15592;314:29014">
                            <p className="leading-[18px] overflow-hidden text-ellipsis">{`View all `}</p>
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="content-stretch flex flex-col gap-[12px] items-start px-[16px] relative shrink-0 w-full" data-node-id="3612:15593" data-name="RECOMMENDED">
                      <p className="[word-break:break-word] font-['Inter'] font-medium leading-[18px] relative shrink-0 text-[13px] text-[color:#40566d] tracking-[0px] whitespace-nowrap" data-node-id="3612:15594">
                        Recommended
                      </p>
                      <div className="content-stretch flex flex-col items-start relative shrink-0 w-full" data-node-id="3612:15595" data-name="RECOMMENDED">
                        <div className="content-stretch drop-shadow-[0px_0.5px_calc(16px/2)_rgba(25,40,57,0.02)] flex flex-col items-start overflow-clip relative rounded-[12px] shrink-0 w-full" data-node-id="3612:15596">
                          <div className="bg-white border-[rgba(108,132,157,0.18)] border-b border-solid content-stretch flex gap-[12px] items-center overflow-clip p-[12px] relative rounded-tl-[12px] rounded-tr-[12px] shrink-0 w-full" data-node-id="3612:15597" data-name="Mobile Method">
                            <ProviderIcon1 className="bg-[white] border border-[rgba(108,132,157,0.18)] border-solid relative rounded-[32px] shrink-0 size-[26px]" type="Google Pay" />
                            <div className="content-stretch flex flex-[1_0_0] gap-[8px] items-start min-w-px relative" data-node-id="3612:15599" data-name="Name/Amount">
                              <div className="content-stretch flex flex-[1_0_0] flex-col gap-[4px] items-start min-w-px relative" data-node-id="3612:15600">
                                <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] relative shrink-0 text-[13px] text-[color:#192839] tracking-[0px] whitespace-nowrap" data-node-id="3612:15601">
                                  <p className="leading-[18px]">Google Pay</p>
                                </div>
                                <div className="content-stretch flex items-center py-[2px] relative rounded-[24px] shrink-0" data-node-id="3612:15602" data-name="Tag">
                                  <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] overflow-hidden relative shrink-0 text-[#006c36] text-[11px] text-ellipsis tracking-[0px] whitespace-nowrap" data-node-id="I3612:15602;7495:55641">
                                    <p className="leading-[14px] overflow-hidden text-ellipsis">15% off on all transactions above ₹499</p>
                                  </div>
                                </div>
                              </div>
                              <div className="content-stretch flex flex-col items-end justify-center relative self-stretch shrink-0" data-node-id="3612:15604" data-name="RHS">
                                <div className="content-stretch flex gap-[4px] items-center justify-end relative shrink-0" data-node-id="3612:15605" data-name="Amount">
                                  <div className="flex items-center justify-center relative shrink-0 size-[16px]">
                                    <div className="-scale-y-100 flex-none rotate-90">
                                      <div className="overflow-clip relative size-[16px]" data-node-id="3612:15607" data-name="arrow-down">
                                        <div className="absolute inset-[34.26%_23.48%_33.33%_23.48%]" data-node-id="I3612:15607;65:837" data-name="Vector">
                                          <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgVector4} />
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                          <div className="bg-white content-stretch flex gap-[12px] items-center overflow-clip p-[12px] relative shrink-0 w-full" data-node-id="3612:15608" data-name="Mobile Method">
                            <ProviderIcon1 className="bg-[white] border border-[rgba(108,132,157,0.18)] border-solid relative rounded-[32px] shrink-0 size-[26px]" />
                            <div className="content-stretch flex flex-[1_0_0] gap-[8px] items-start min-w-px relative" data-node-id="3612:15610" data-name="Name/Amount">
                              <div className="content-stretch flex flex-[1_0_0] flex-col gap-[4px] items-start min-w-px relative" data-node-id="3612:15611">
                                <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] relative shrink-0 text-[13px] text-[color:#192839] tracking-[0px] whitespace-nowrap" data-node-id="3612:15612">
                                  <p className="leading-[18px]">HDFC Credit ***5284</p>
                                </div>
                              </div>
                              <div className="content-stretch flex flex-col gap-[8px] items-end justify-center relative self-stretch shrink-0" data-node-id="3612:15614" data-name="RHS">
                                <div className="content-stretch flex gap-[4px] items-center justify-end relative shrink-0" data-node-id="3612:15615" data-name="Amount">
                                  <div className="flex items-center justify-center relative shrink-0 size-[16px]">
                                    <div className="-scale-y-100 flex-none rotate-90">
                                      <div className="overflow-clip relative size-[16px]" data-node-id="3612:15617" data-name="arrow-down">
                                        <div className="absolute inset-[34.26%_23.48%_33.33%_23.48%]" data-node-id="I3612:15617;65:837" data-name="Vector">
                                          <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgVector4} />
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="content-stretch flex flex-col gap-[12px] h-[495px] items-start px-[16px] relative shrink-0 w-full" data-node-id="3612:15620">
                      <p className="[word-break:break-word] font-['Inter'] font-medium leading-[20px] not-italic relative shrink-0 text-[13px] text-[color:#40566d] whitespace-nowrap" data-node-id="3612:15621">
                        More ways to pay
                      </p>
                      <div className="relative shrink-0 w-[343px]" data-node-id="3612:15622" style={{ height: containerHeight }}>
                        <div className="absolute contents left-0 top-[-0.27px]" data-node-id="3612:15623">
                          <div className="absolute shadow-[0_1px_3px_rgba(25,40,57,0.05)] left-0 overflow-clip right-0 rounded-[12px] top-[3.56px]" data-node-id="3612:15624" data-card-id="upi" style={{ height: upiExpanded ? 210 : 77 }}>
                            <div className="absolute contents left-[-1px] right-[-1px] top-[-0.88px]" data-node-id="3612:15625">
                              <div className="absolute bg-[white] content-stretch flex h-[77px] items-center justify-between left-0 p-[12px] right-0 top-[0.12px]" data-node-id="3612:15626" data-name="Method dropdown" data-highlight-color={highlightDataAttr('upi')} style={highlightStyle('upi')}>
                                {cfg.badges.upi && cfg.badgeLayout === 'above-price' && (
                                  <div className="absolute top-[8px] right-[12px] z-[3]">
                                    <PayBadgeInline color={cfg.badges.upi.color} text={cfg.badges.upi.text} />
                                  </div>
                                )}
                                <div className="content-stretch flex gap-[12px] items-center relative shrink-0" data-node-id="3612:15627" data-name="Method">
                                  <ProvidersIcons className="relative shrink-0 size-[24px]" type="UPI" />
                                  <div className="content-stretch flex flex-col gap-[4px] items-start relative shrink-0 w-[170px]" data-node-id="3612:15629" data-name="Text">
                                    <div className="content-stretch flex flex-col gap-[4px] h-[22px] items-start justify-center relative shrink-0 w-full" data-node-id="3612:15630" data-name="Middle">
                                      <div className="content-stretch flex gap-[4px] items-center leading-[0] relative shrink-0" data-node-id="3612:15631" data-name="Method name">
                                        <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center not-italic relative shrink-0 text-[14px] text-[color:#192839] whitespace-nowrap" data-node-id="3612:15632">
                                          <p className="leading-[20px]">UPI</p>
                                        </div>
                                        <div className="content-stretch flex items-center relative shrink-0" data-node-id="3612:15633" data-name="Providers">
                                          <div className="grid-cols-[max-content] grid-rows-[max-content] inline-grid mr-[-6.704px] place-items-start relative shrink-0" data-node-id="3612:15634" data-name="Group">
                                            <div className="bg-[white] border-[0.917px] border-[#e3eaf3] border-solid col-start-1 ml-0 mt-0 relative rounded-[16.5px] row-start-1 size-[22px]" data-node-id="3612:15635" data-name="Rectangle" />
                                            <div className="col-start-1 ml-[5.12px] mt-[5.12px] relative row-start-1 size-[12.29px]" data-node-id="3612:15636" data-name="Image">
                                              <div className="absolute inset-0 overflow-hidden pointer-events-none">
                                                <img alt="" className="absolute left-[-15.64%] max-w-none size-[131.28%] top-[-15.64%]" src={imgImage} />
                                              </div>
                                            </div>
                                          </div>
                                          <div className="grid-cols-[max-content] grid-rows-[max-content] inline-grid mr-[-6.704px] place-items-start relative shrink-0" data-node-id="3612:15637" data-name="Group">
                                            <div className="bg-[white] border-[0.917px] border-[#e3eaf3] border-solid col-start-1 ml-0 mt-0 relative rounded-[16.5px] row-start-1 size-[22px]" data-node-id="3612:15638" data-name="Rectangle" />
                                            <div className="col-start-1 ml-[4.79px] mt-[5.12px] relative row-start-1 size-[12.29px]" data-node-id="3612:15639" data-name="Image">
                                              <div className="absolute inset-0 overflow-hidden pointer-events-none">
                                                <img alt="" className="absolute left-0 max-w-none size-full top-0" src={imgImage1} />
                                              </div>
                                            </div>
                                          </div>
                                          <div className="grid-cols-[max-content] grid-rows-[max-content] inline-grid place-items-start relative shrink-0" data-node-id="3612:15640" data-name="Group">
                                            <div className="bg-[white] border-[0.917px] border-[#e3eaf3] border-solid col-start-1 ml-0 mt-0 relative rounded-[16.5px] row-start-1 size-[22px]" data-node-id="3612:15641" data-name="Rectangle" />
                                            <div className="col-start-1 grid-cols-[max-content] grid-rows-[max-content] inline-grid ml-[4.87px] mt-[4.77px] place-items-start relative row-start-1" data-node-id="3612:15642" data-name="Group">
                                              <div className="col-start-1 ml-0 mt-0 relative row-start-1 size-[12.909px]" data-node-id="3612:15643" data-name="Rectangle" />
                                              <div className="col-start-1 h-[11.761px] ml-[2.3px] mt-[0.57px] relative row-start-1 w-[8.308px]" data-node-id="3612:15644" data-name="Group">
                                                <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgGroup} />
                                              </div>
                                            </div>
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                    <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#006c36] text-[11px] w-full" data-node-id="3612:15648">
                                      <p className="leading-[18px]">Save ₹150 extra</p>
                                    </div>
                                  </div>
                                </div>
                                <div className="content-stretch flex gap-[6px] items-center justify-end relative shrink-0 w-[67px]" data-node-id="3612:15649">
                                  <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[11px] text-[color:rgba(67,75,81,0.32)] whitespace-nowrap" data-node-id="3612:15650">
                                    <p className="[text-decoration-skip-ink:none] [text-underline-position:from-font] decoration-from-font decoration-solid leading-[20px] line-through">₹1249</p>
                                  </div>
                                  <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[13px] text-[color:#192839] w-[39.089px]" data-node-id="3612:15651">
                                    <p className="leading-[20px]">₹1249</p>
                                  </div>
                                  <div
                                    className="flex items-center justify-center relative shrink-0 size-[16px] cursor-pointer pointer-events-auto"
                                    onClick={(e) => { e.stopPropagation(); setUpiExpanded((v) => !v); }}
                                  >
                                    <div
                                      className="flex-none transition-transform duration-200"
                                      style={{ transform: upiExpanded ? 'rotate(180deg)' : 'rotate(0deg)' }}
                                    >
                                      <div className="content-stretch flex gap-[4px] items-center relative" data-node-id="3612:15652" data-name="RHS">
                                        <div className="overflow-clip relative shrink-0 size-[16px]" data-node-id="3612:15654" data-name="arrow-down">
                                          <div className="absolute inset-[34.26%_23.48%_33.33%_23.48%]" data-node-id="I3612:15654;65:837" data-name="Vector">
                                            <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgVector5} />
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </div>
                              {upiExpanded && (
                              <div className="absolute bg-[#f7f9ff] content-stretch flex flex-col gap-[12px] items-start left-0 p-[16px] right-0 top-[70.12px]" data-node-id="3612:15655" style={upiTintStyle}>
                                <div className="content-stretch flex gap-[12px] items-start relative shrink-0 w-full" data-node-id="3612:15656">
                                  <div className="bg-[white] border border-[rgba(108,132,157,0.18)] border-solid content-stretch flex flex-[1_0_0] gap-[8px] h-[48px] items-center min-w-px overflow-clip pl-[8px] pr-[16px] py-[8px] relative rounded-[8px] shadow-[0px_0.5px_16px_0px_rgba(25,40,57,0.02)]" data-node-id="3612:15657">
                                    <ProviderIcon className="bg-[white] border border-[rgba(108,132,157,0.18)] border-solid relative rounded-[32px] shrink-0 size-[26px]" />
                                    <div className="[word-break:break-word] content-stretch flex flex-[1_0_0] flex-col font-['Inter'] font-medium items-start leading-[0] min-w-px not-italic relative" data-node-id="I3612:15657;133:13495" data-name="Body">
                                      <div className="flex flex-col justify-center relative shrink-0 text-[13px] text-[color:#192839] w-full" data-node-id="I3612:15657;133:13483">
                                        <p className="leading-[20px]">Google Pay</p>
                                      </div>
                                      <div className="flex flex-col justify-center overflow-hidden relative shrink-0 text-[#006c36] text-[11px] text-ellipsis w-full whitespace-nowrap" data-node-id="I3612:15657;133:13493">
                                        <p className="leading-[18px] overflow-hidden text-ellipsis">5% Cashback</p>
                                      </div>
                                    </div>
                                  </div>
                                  <div className="bg-[white] border border-[rgba(108,132,157,0.18)] border-solid content-stretch flex flex-[1_0_0] gap-[8px] h-[48px] items-center min-w-px overflow-clip pl-[8px] pr-[16px] py-[8px] relative rounded-[8px] shadow-[0px_0.5px_16px_0px_rgba(25,40,57,0.02)]" data-node-id="3612:15658">
                                    <ProviderIcon className="bg-[white] border border-[rgba(108,132,157,0.18)] border-solid relative rounded-[32px] shrink-0 size-[26px]" type="PayTM" />
                                    <div className="content-stretch flex flex-[1_0_0] flex-col items-start min-w-px relative" data-node-id="I3612:15658;133:13522" data-name="Body">
                                      <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[13px] text-[color:#192839] w-full" data-node-id="I3612:15658;133:13523">
                                        <p className="leading-[20px]">PayTM</p>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                                <div className="content-stretch flex gap-[12px] items-start relative shrink-0 w-full" data-node-id="3612:15659">
                                  <div className="bg-[white] border border-[rgba(108,132,157,0.18)] border-solid content-stretch flex flex-[1_0_0] gap-[8px] h-[48px] items-center min-w-px overflow-clip pl-[8px] pr-[16px] py-[8px] relative rounded-[8px] shadow-[0px_0.5px_16px_0px_rgba(25,40,57,0.02)]" data-node-id="3612:15660">
                                    <ProviderIcon className="bg-[white] border border-[rgba(108,132,157,0.18)] border-solid relative rounded-[32px] shrink-0 size-[26px]" type="PhonePe" />
                                    <div className="content-stretch flex flex-[1_0_0] flex-col items-start min-w-px relative" data-node-id="I3612:15660;133:13507" data-name="Body">
                                      <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[13px] text-[color:#192839] w-full" data-node-id="I3612:15660;133:13508">
                                        <p className="leading-[20px]">PhonePe</p>
                                      </div>
                                    </div>
                                  </div>
                                  <div className="bg-[white] border border-[rgba(108,132,157,0.18)] border-solid content-stretch flex flex-[1_0_0] gap-[8px] h-[48px] items-center min-w-px overflow-clip pl-[8px] pr-[16px] py-[8px] relative rounded-[8px] shadow-[0px_0.5px_16px_0px_rgba(25,40,57,0.02)]" data-node-id="3612:15661">
                                    <div className="bg-[white] border border-[rgba(108,132,157,0.18)] border-solid relative rounded-[32px] shrink-0 size-[26px]" data-node-id="I3612:15661;133:13534" data-name="Type=More">
                                      <div className="-translate-x-1/2 -translate-y-1/2 absolute left-1/2 overflow-clip size-[16px] top-1/2" data-node-id="I3612:15661;133:13534;133:13546" data-name="more">
                                        <div className="absolute inset-[41.67%_12.5%]" data-node-id="I3612:15661;133:13534;133:13546;133:13542" data-name="Vector">
                                          <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgVector6} />
                                        </div>
                                      </div>
                                    </div>
                                    <div className="[word-break:break-word] content-stretch flex flex-[1_0_0] flex-col items-start leading-[0] min-w-px not-italic relative" data-node-id="I3612:15661;133:13535" data-name="Body">
                                      <div className="flex flex-col font-['Inter'] font-medium justify-center relative shrink-0 text-[13px] text-[color:#192839] w-full" data-node-id="I3612:15661;133:13536">
                                        <p className="leading-[20px]">More</p>
                                      </div>
                                      <div className="flex flex-col font-['Inter'] font-normal justify-center relative shrink-0 text-[11px] text-[color:#768ea7] w-full" data-node-id="I3612:15661;133:13537">
                                        <p className="leading-[18px]">{`Apps & UPI ID`}</p>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </div>
                              )}
                            </div>
                          </div>
                          {cfg.badges.upi && cfg.badgeLayout === 'centered' ? <PayBadge color={cfg.badges.upi.color} text={cfg.badges.upi.text} topPx={-0.88} /> : null}
                        </div>
                        <div className="absolute contents left-0 top-[225.72px]" data-node-id="3612:15668">
                          <div className="absolute contents left-0 top-[225.72px]" data-node-id="3612:15669">
                            <div className="absolute bg-[white] shadow-[0_1px_3px_rgba(25,40,57,0.05)] h-[84.444px] left-0 rounded-[12px] w-[343px]" data-node-id="3612:15670" data-name="Method dropdown" data-card-id="cards" data-highlight-color={highlightDataAttr('cards')} style={{ top: cardTops.cards, ...highlightStyle('cards') }}>
                              {cfg.badges.cards && cfg.badgeLayout === 'above-price' && (
                                <div className="absolute top-[8px] right-[12px] z-[3]">
                                  <PayBadgeInline color={cfg.badges.cards.color} text={cfg.badges.cards.text} />
                                </div>
                              )}
                              <div className="absolute content-stretch flex gap-[12px] items-center left-[11px] top-[16px]" data-node-id="3612:15671">
                                <ProvidersIcons className="relative shrink-0 size-[24px]" type="Card" />
                                <div className="content-stretch flex flex-col gap-[4px] items-start relative shrink-0 w-[170px]" data-node-id="3612:15673" data-name="Frame">
                                  <div className="content-stretch flex flex-col gap-[4px] h-[22px] items-start justify-center relative shrink-0 w-full" data-node-id="3612:15674" data-name="Middle">
                                    <div className="content-stretch flex gap-[4px] items-center leading-[0] relative shrink-0" data-node-id="3612:15675" data-name="Method name">
                                      <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center not-italic relative shrink-0 text-[14px] text-[color:#192839] whitespace-nowrap" data-node-id="3612:15676">
                                        <p className="leading-[20px]">Cards</p>
                                      </div>
                                      <div className="content-stretch flex items-start relative shrink-0" data-node-id="3612:15677" data-name="Providers">
                                        <div className="grid-cols-[max-content] grid-rows-[max-content] inline-grid mr-[-6.704px] place-items-start relative shrink-0" data-node-id="3612:15678" data-name="Group">
                                          <div className="bg-[white] border-[0.917px] border-[#e3eaf3] border-solid col-start-1 ml-0 mt-0 relative rounded-[16.5px] row-start-1 size-[22px]" data-node-id="3612:15679" data-name="Rectangle" />
                                          <div className="col-start-1 h-[6.417px] ml-[2.75px] mt-[8.25px] relative row-start-1 w-[16.5px]" data-node-id="3612:15680" data-name="Image">
                                            <div className="absolute inset-0 overflow-hidden pointer-events-none">
                                              <img alt="" className="absolute h-[210.28%] left-[-22.49%] max-w-none top-[-53.27%] w-[148.7%]" src={imgImage9} />
                                            </div>
                                          </div>
                                        </div>
                                        <div className="grid-cols-[max-content] grid-rows-[max-content] inline-grid mr-[-6.704px] place-items-start relative shrink-0" data-node-id="3612:15681" data-name="Group">
                                          <div className="bg-[white] border-[0.917px] border-[#e3eaf3] border-solid col-start-1 ml-0 mt-0 relative rounded-[16.5px] row-start-1 size-[22px]" data-node-id="3612:15682" data-name="Rectangle" />
                                          <div className="col-start-1 ml-[4.58px] mt-[4.58px] relative row-start-1 size-[12.833px]" data-node-id="3612:15683" data-name="Image">
                                            <img alt="" className="absolute inset-0 max-w-none object-cover pointer-events-none size-full" src={imgImage10} />
                                          </div>
                                        </div>
                                        <div className="grid-cols-[max-content] grid-rows-[max-content] inline-grid place-items-start relative shrink-0" data-node-id="3612:15684" data-name="Group">
                                          <div className="bg-[white] border-[0.917px] border-[#e3eaf3] border-solid col-start-1 ml-0 mt-0 relative rounded-[16.5px] row-start-1 size-[22px]" data-node-id="3612:15685" data-name="Rectangle" />
                                          <div className="col-start-1 h-[4.583px] ml-[2.75px] mt-[9.17px] relative row-start-1 w-[17.417px]" data-node-id="3612:15686" data-name="Image">
                                            <div className="absolute inset-0 overflow-hidden pointer-events-none">
                                              <img alt="" className="absolute h-[136.22%] left-[-10%] max-w-none top-[-18.11%] w-[115%]" src={imgImage11} />
                                            </div>
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                  <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center not-italic relative shrink-0 text-[#006c36] text-[11px] w-full" data-node-id="3612:15688">
                                    <p className="leading-[14px]">Get up to ₹500 cashback on every transaction</p>
                                  </div>
                                </div>
                              </div>
                              <div className="absolute content-stretch flex gap-[6px] items-center justify-end left-[263px] top-[27px] w-[67px]" data-node-id="3612:15689">
                                <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[11px] text-[color:rgba(67,75,81,0.32)] whitespace-nowrap" data-node-id="3612:15690">
                                  <p className="[text-decoration-skip-ink:none] [text-underline-position:from-font] decoration-from-font decoration-solid leading-[20px] line-through">₹1249</p>
                                </div>
                                <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[13px] text-[color:#192839] w-[39.089px]" data-node-id="3612:15691">
                                  <p className="leading-[20px]">₹1249</p>
                                </div>
                                <div className="flex items-center justify-center relative shrink-0 size-[16px]">
                                  <div className="-rotate-90 flex-none">
                                    <div className="content-stretch flex gap-[4px] items-center relative" data-node-id="3612:15692" data-name="RHS">
                                      <div className="overflow-clip relative shrink-0 size-[16px]" data-node-id="3612:15694" data-name="arrow-down">
                                        <div className="absolute inset-[34.26%_23.48%_33.33%_23.48%]" data-node-id="I3612:15694;65:837" data-name="Vector">
                                          <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgVector5} />
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                        <div className="absolute bg-[white] shadow-[0_1px_3px_rgba(25,40,57,0.05)] content-stretch flex h-[66px] isolate items-center justify-between left-0 p-[12px] right-0 rounded-[12px]" data-node-id="3612:15695" data-name="Method dropdown" data-card-id="netbanking" data-highlight-color={highlightDataAttr('netbanking')} style={{ top: cardTops.netbanking, ...highlightStyle('netbanking') }}>
                          {cfg.badges.netbanking && cfg.badgeLayout === 'above-price' && (
                            <div className="absolute top-[8px] right-[12px] z-[3]">
                              <PayBadgeInline color={cfg.badges.netbanking.color} text={cfg.badges.netbanking.text} />
                            </div>
                          )}
                          <div className="content-stretch flex gap-[12px] items-center relative shrink-0 z-[2]" data-node-id="3612:15696">
                            <ProvidersIcons className="relative shrink-0 size-[24px]" type="Netbanking" />
                            <div className="content-stretch flex flex-col gap-[4px] items-start leading-[0] relative shrink-0 w-[170px]" data-node-id="3612:15698" data-name="Frame">
                              <div className="content-stretch flex gap-[4px] items-center relative shrink-0" data-node-id="3612:15699" data-name="Method name">
                                <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center not-italic relative shrink-0 text-[14px] text-[color:#192839] whitespace-nowrap" data-node-id="3612:15700">
                                  <p className="leading-[20px]">Netbanking</p>
                                </div>
                                <div className="content-stretch flex items-center relative shrink-0" data-node-id="3612:15701" data-name="Providers">
                                  <div className="grid-cols-[max-content] grid-rows-[max-content] inline-grid mr-[-6.704px] place-items-start relative shrink-0" data-node-id="3612:15702" data-name="Group">
                                    <div className="bg-[white] border-[0.917px] border-[#e3eaf3] border-solid col-start-1 ml-0 mt-0 relative rounded-[16.5px] row-start-1 size-[22px]" data-node-id="3612:15703" data-name="Rectangle" />
                                    <div className="col-start-1 ml-[5.12px] mt-[5.12px] relative row-start-1 size-[12.29px]" data-node-id="3612:15704" data-name="Image">
                                      <div className="absolute inset-0 overflow-hidden pointer-events-none">
                                        <img alt="" className="absolute left-[-15.64%] max-w-none size-[131.28%] top-[-15.64%]" src={imgImage} />
                                      </div>
                                    </div>
                                  </div>
                                  <div className="grid-cols-[max-content] grid-rows-[max-content] inline-grid mr-[-6.704px] place-items-start relative shrink-0" data-node-id="3612:15705" data-name="Group">
                                    <div className="bg-[white] border-[0.917px] border-[#e3eaf3] border-solid col-start-1 ml-0 mt-0 relative rounded-[16.5px] row-start-1 size-[22px]" data-node-id="3612:15706" data-name="Rectangle" />
                                    <div className="col-start-1 ml-[4.79px] mt-[5.12px] relative row-start-1 size-[12.29px]" data-node-id="3612:15707" data-name="Image">
                                      <div className="absolute inset-0 overflow-hidden pointer-events-none">
                                        <img alt="" className="absolute left-0 max-w-none size-full top-0" src={imgImage1} />
                                      </div>
                                    </div>
                                  </div>
                                  <div className="grid-cols-[max-content] grid-rows-[max-content] inline-grid place-items-start relative shrink-0" data-node-id="3612:15708" data-name="Group">
                                    <div className="bg-[white] border-[0.917px] border-[#e3eaf3] border-solid col-start-1 ml-0 mt-0 relative rounded-[16.5px] row-start-1 size-[22px]" data-node-id="3612:15709" data-name="Rectangle" />
                                    <div className="col-start-1 grid-cols-[max-content] grid-rows-[max-content] inline-grid ml-[4.87px] mt-[4.77px] place-items-start relative row-start-1" data-node-id="3612:15710" data-name="Group">
                                      <div className="col-start-1 ml-0 mt-0 relative row-start-1 size-[12.909px]" data-node-id="3612:15711" data-name="Rectangle" />
                                      <div className="col-start-1 h-[11.761px] ml-[2.3px] mt-[0.57px] relative row-start-1 w-[8.308px]" data-node-id="3612:15712" data-name="Group">
                                        <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgGroup1} />
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </div>
                              <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center min-w-full not-italic relative shrink-0 text-[#006c36] text-[11px] w-[min-content]" data-node-id="3612:15715">
                                <p className="leading-[18px]">Extra 5% cashback</p>
                              </div>
                            </div>
                          </div>
                          <div className="content-stretch flex gap-[6px] items-center justify-end relative shrink-0 w-[67px] z-[1]" data-node-id="3612:15716">
                            <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[11px] text-[color:rgba(67,75,81,0.32)] whitespace-nowrap" data-node-id="3612:15717">
                              <p className="[text-decoration-skip-ink:none] [text-underline-position:from-font] decoration-from-font decoration-solid leading-[20px] line-through">₹1286</p>
                            </div>
                            <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[13px] text-[color:#192839] w-[39.089px]" data-node-id="3612:15718">
                              <p className="leading-[20px]">₹1286</p>
                            </div>
                            <div
                              className="flex items-center justify-center relative shrink-0 size-[16px] cursor-pointer pointer-events-auto"
                              onClick={(e) => { e.stopPropagation(); setNetbankingExpanded((v) => !v); }}
                            >
                              <div
                                className="flex-none transition-transform duration-200"
                                style={{ transform: netbankingExpanded ? 'rotate(180deg)' : 'rotate(0deg)' }}
                              >
                                <div className="content-stretch flex gap-[4px] items-center relative" data-node-id="3612:15719" data-name="RHS">
                                  <div className="overflow-clip relative shrink-0 size-[16px]" data-node-id="3612:15721" data-name="arrow-down">
                                    <div className="absolute inset-[34.26%_23.48%_33.33%_23.48%]" data-node-id="I3612:15721;65:837" data-name="Vector">
                                      <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgVector5} />
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                        <div className="absolute contents left-0 top-[387.85px]" data-node-id="3612:15722">
                          <div className="absolute bg-[white] shadow-[0_1px_3px_rgba(25,40,57,0.05)] h-[85.502px] left-0 right-0 rounded-[12px]" data-node-id="3612:15723" data-name="Method dropdown" data-card-id="emi" data-highlight-color={highlightDataAttr('emi')} style={{ top: cardTops.emi, ...highlightStyle('emi') }}>
                            {cfg.badges.emi && cfg.badgeLayout === 'above-price' && (
                              <div className="absolute top-[8px] right-[12px] z-[3]">
                                <PayBadgeInline color={cfg.badges.emi.color} text={cfg.badges.emi.text} />
                              </div>
                            )}
                            <div className="absolute content-stretch flex gap-[12px] items-center left-[11px] top-[17px]" data-node-id="3612:15724">
                              <ProvidersIcons className="relative shrink-0 size-[24px]" type="EMI" />
                              <div className="content-stretch flex flex-col gap-[4px] items-start relative shrink-0 w-[170px]" data-node-id="3612:15726" data-name="Frame">
                                <div className="h-[22px] relative shrink-0 w-[82px]" data-node-id="3612:15727" data-name="image 24563">
                                  <img alt="" className="absolute inset-0 max-w-none object-cover pointer-events-none size-full" src={imgImage24563} />
                                  {/* The composite image bakes "EMI" + provider logos together.
                                      When the card is highlighted, the dark "EMI" text loses
                                      contrast. Cover it with a same-coloured tile and write a
                                      white "EMI" on top. Width matches roughly the EMI part of
                                      the image (~36px of the 82px width). */}
                                  {isHighlighted('emi') && (
                                    <div
                                      className="absolute left-0 top-0 h-[22px] w-[36px] flex items-center"
                                      style={{ backgroundColor: HIGHLIGHT_COLOR_HEX[cfg.highlight!.color] }}
                                    >
                                      <p className="font-['Inter'] font-medium text-[14px] leading-[20px] text-white">EMI</p>
                                    </div>
                                  )}
                                </div>
                                <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center not-italic relative shrink-0 text-[#006c36] text-[11px] w-full" data-node-id="3612:15728">
                                  <p className="leading-[14px]">No-cost EMI, save up to ₹250 on processing fees</p>
                                </div>
                              </div>
                            </div>
                            <div className="absolute content-stretch flex gap-[6px] items-center justify-end left-[263px] top-[28px] w-[67px]" data-node-id="3612:15729">
                              <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[11px] text-[color:rgba(67,75,81,0.32)] whitespace-nowrap" data-node-id="3612:15730">
                                <p className="[text-decoration-skip-ink:none] [text-underline-position:from-font] decoration-from-font decoration-solid leading-[20px] line-through">₹1267</p>
                              </div>
                              <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[13px] text-[color:#192839] w-[39.089px]" data-node-id="3612:15731">
                                <p className="leading-[20px]">₹1267</p>
                              </div>
                              <div className="flex items-center justify-center relative shrink-0 size-[16px]">
                                <div className="-rotate-90 flex-none">
                                  <div className="content-stretch flex gap-[4px] items-center relative" data-node-id="3612:15732" data-name="RHS">
                                    <div className="overflow-clip relative shrink-0 size-[16px]" data-node-id="3612:15734" data-name="arrow-down">
                                      <div className="absolute inset-[34.26%_23.48%_33.33%_23.48%]" data-node-id="I3612:15734;65:837" data-name="Vector">
                                        <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgVector5} />
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                          {cfg.badges.emi && cfg.badgeLayout === 'centered' ? <PayBadge color={cfg.badges.emi.color} text={cfg.badges.emi.text} topPx={badgeTops.emi} /> : null}
                          {cfg.badges.netbanking && cfg.badgeLayout === 'centered' ? <PayBadge color={cfg.badges.netbanking.color} text={cfg.badges.netbanking.text} topPx={badgeTops.netbanking} /> : null}
                          {netbankingExpanded && (
                          <div
                            className="absolute bg-[#f7f9ff] content-stretch flex flex-col gap-[12px] items-start left-0 p-[16px] right-0 rounded-[12px] shadow-[0_1px_3px_rgba(25,40,57,0.05)]"
                            style={{ top: cardTops.netbanking + 66 }}
                          >
                            <div className="content-stretch flex gap-[12px] items-start relative shrink-0 w-full">
                              <div className="bg-[white] border border-[rgba(108,132,157,0.18)] border-solid content-stretch flex flex-[1_0_0] gap-[8px] h-[48px] items-center min-w-px overflow-clip pl-[8px] pr-[16px] py-[8px] relative rounded-[8px] shadow-[0px_0.5px_16px_0px_rgba(25,40,57,0.02)]" data-nb-inner="true">
                                <ProviderIcon className="bg-[white] border border-[rgba(108,132,157,0.18)] border-solid relative rounded-[32px] shrink-0 size-[26px]" />
                                <div className="content-stretch flex flex-[1_0_0] flex-col items-start min-w-px relative">
                                  <p className="font-['Inter'] font-medium text-[13px] text-[#192839] leading-[20px]">Google Pay</p>
                                  <p className="font-['Inter'] font-medium text-[11px] text-[#006c36] leading-[18px]">5% Cashback</p>
                                </div>
                              </div>
                              <div className="bg-[white] border border-[rgba(108,132,157,0.18)] border-solid content-stretch flex flex-[1_0_0] gap-[8px] h-[48px] items-center min-w-px overflow-clip pl-[8px] pr-[16px] py-[8px] relative rounded-[8px] shadow-[0px_0.5px_16px_0px_rgba(25,40,57,0.02)]" data-nb-inner="true">
                                <ProviderIcon className="bg-[white] border border-[rgba(108,132,157,0.18)] border-solid relative rounded-[32px] shrink-0 size-[26px]" type="PayTM" />
                                <p className="font-['Inter'] font-medium text-[13px] text-[#192839] leading-[20px]">PayTM</p>
                              </div>
                            </div>
                            <div className="content-stretch flex gap-[12px] items-start relative shrink-0 w-full">
                              <div className="bg-[white] border border-[rgba(108,132,157,0.18)] border-solid content-stretch flex flex-[1_0_0] gap-[8px] h-[48px] items-center min-w-px overflow-clip pl-[8px] pr-[16px] py-[8px] relative rounded-[8px] shadow-[0px_0.5px_16px_0px_rgba(25,40,57,0.02)]" data-nb-inner="true">
                                <ProviderIcon className="bg-[white] border border-[rgba(108,132,157,0.18)] border-solid relative rounded-[32px] shrink-0 size-[26px]" type="PhonePe" />
                                <p className="font-['Inter'] font-medium text-[13px] text-[#192839] leading-[20px]">PhonePe</p>
                              </div>
                              <div className="bg-[white] border border-[rgba(108,132,157,0.18)] border-solid content-stretch flex flex-[1_0_0] gap-[8px] h-[48px] items-center min-w-px overflow-clip pl-[8px] pr-[16px] py-[8px] relative rounded-[8px] shadow-[0px_0.5px_16px_0px_rgba(25,40,57,0.02)]" data-nb-inner="true">
                                <div className="bg-[white] border border-[rgba(108,132,157,0.18)] border-solid relative rounded-[32px] shrink-0 size-[26px] flex items-center justify-center">
                                  <img alt="" className="size-[16px]" src={imgVector6} />
                                </div>
                                <div className="content-stretch flex flex-[1_0_0] flex-col items-start min-w-px relative">
                                  <p className="font-['Inter'] font-medium text-[13px] text-[#192839] leading-[20px]">More</p>
                                  <p className="font-['Inter'] font-normal text-[11px] text-[#768ea7] leading-[18px]">Apps &amp; UPI ID</p>
                                </div>
                              </div>
                            </div>
                          </div>
                          )}
                        </div>
                        <div className="absolute bg-[white] shadow-[0_1px_3px_rgba(25,40,57,0.05)] content-stretch flex h-[66px] isolate items-center justify-between left-0 p-[12px] right-0 rounded-[12px]" data-node-id="3612:15741" data-name="Method dropdown" data-card-id="cod" data-highlight-color={highlightDataAttr('cod')} style={{ top: cardTops.cod, ...highlightStyle('cod') }}>
                          {cfg.badges.cod && cfg.badgeLayout === 'above-price' && (
                            <div className="absolute top-[8px] right-[12px] z-[3]">
                              <PayBadgeInline color={cfg.badges.cod.color} text={cfg.badges.cod.text} />
                            </div>
                          )}
                          <div className="content-stretch flex gap-[12px] items-center relative shrink-0 z-[2]" data-node-id="3612:15742">
                            <ProvidersIcons className="relative shrink-0 size-[24px]" />
                            <div className="[word-break:break-word] content-stretch flex flex-col font-['Inter'] font-medium gap-[4px] items-start leading-[0] relative shrink-0 w-[170px]" data-node-id="3612:15744" data-name="Frame">
                              <div className="flex flex-col justify-center not-italic relative shrink-0 text-[13px] text-[color:#192839] w-full" data-node-id="3612:15745">
                                <p className="leading-[20px]">Cash on Delivery</p>
                              </div>
                              <div className="flex flex-col justify-center relative shrink-0 text-[11px] text-[color:#d92d20] tracking-[0px] w-full" data-node-id="3612:15746">
                                <p className="leading-[14px]">+₹150 Extra</p>
                              </div>
                            </div>
                          </div>
                          <div className="content-stretch flex gap-[6px] items-center justify-end relative shrink-0 w-[67px] z-[1]" data-node-id="3612:15747">
                            <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[11px] text-[color:rgba(67,75,81,0.32)] whitespace-nowrap" data-node-id="3612:15748">
                              <p className="[text-decoration-skip-ink:none] [text-underline-position:from-font] decoration-from-font decoration-solid leading-[20px] line-through">₹1249</p>
                            </div>
                            <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[13px] text-[color:#192839] w-[39.089px]" data-node-id="3612:15749">
                              <p className="leading-[20px]">₹1249</p>
                            </div>
                            <div className="flex items-center justify-center relative shrink-0 size-[16px]">
                              <div className="-rotate-90 flex-none">
                                <div className="content-stretch flex gap-[4px] items-center relative" data-node-id="3612:15750" data-name="RHS">
                                  <div className="overflow-clip relative shrink-0 size-[16px]" data-node-id="3612:15752" data-name="arrow-down">
                                    <div className="absolute inset-[34.26%_23.48%_33.33%_23.48%]" data-node-id="I3612:15752;65:837" data-name="Vector">
                                      <img alt="" className="absolute block inset-0 max-w-none size-full" src={imgVector5} />
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                        {cfg.badges.cards && cfg.badgeLayout === 'centered' ? <PayBadge color={cfg.badges.cards.color} text={cfg.badges.cards.text} topPx={badgeTops.cards} /> : null}
                        {cfg.badges.cod && cfg.badgeLayout === 'centered' ? <PayBadge color={cfg.badges.cod.color} text={cfg.badges.cod.text} topPx={badgeTops.cod} /> : null}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── PaymentMethodsDefault.tsx ───────────────────────────────────────────
const pmdImgChunkMoney = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgChunkMoney.svg";
const pmdImgP = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgP.svg";
const pmdImgNetbanking = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgNetbanking.svg";
const pmdImgCard = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgCard.svg";
const pmdImgUpi = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgUpi.svg";
const pmdImgImage = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgImage.png";
const pmdImgImage1 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgImage1.png";
const pmdImgIcon = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgIcon.svg";
const pmdImgVector = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgVector.svg";
const pmdImgIcon1 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgIcon1.svg";
const pmdImgStarGlass = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgStarGlass.svg";
const pmdImgIcon2 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgIcon2.svg";
const pmdImgImage2 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgImage2.png";
const pmdImgImage3 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgImage3.png";
const pmdImgImage4 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgImage4.png";
const pmdImgImage5 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgImage5.png";
const pmdImgFrame = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgFrame.svg";
const pmdImgChunkCircleCheckmark = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgChunkCircleCheckmark.svg";
const pmdImgChunkScribble = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgChunkScribble.svg";
const pmdImgEllipse2122 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgEllipse2122.svg";
const pmdImgEllipse2123 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgEllipse2123.svg";
const pmdImgEllipse2124 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgEllipse2124.svg";
const pmdImg = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_img.svg";
const pmdImg1 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_img1.svg";
const pmdImgGroup1321316150 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgGroup1321316150.svg";
const pmdImgSubtract = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgSubtract.svg";
const pmdImgSubtract1 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgSubtract1.svg";
const pmdImgGroup1321316133 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgGroup1321316133.svg";
const pmdImgGroup1321316135 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgGroup1321316135.svg";
const pmdImgGroup1321316146 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgGroup1321316146.svg";
const pmdImgGroup1321316151 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgGroup1321316151.svg";
const pmdImgSubtract2 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgSubtract2.svg";
const pmdImgSubtract3 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgSubtract3.svg";
const pmdImgShield = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgShield.svg";
const pmdImgRzpLogo = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgRzpLogo.svg";
const pmdImgRtbLogo = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgRtbLogo.svg";
const pmdImgImage6 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgImage6.png";
const pmdImgImage7 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgImage7.png";
const pmdImgImage8 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgImage8.png";
const pmdImgImage24552 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgImage24552.png";
const pmdImgImage9 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgImage9.png";
const pmdImgImage10 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgImage10.png";
const pmdImgImage11 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgImage11.png";
const pmdImgImage24550 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgImage24550.png";
const pmdImgImage24551 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgImage24551.png";
const pmdImgImage12 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgImage12.png";
const pmdImgVector1 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgVector1.svg";
const pmdImgVector2 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgVector2.svg";
const pmdImgBase = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgBase.svg";
const pmdImgHome = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgHome.svg";
const pmdImgLock = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgLock.svg";
const pmdImgMore = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgMore.svg";
const pmdImgVector3 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgVector3.svg";
const pmdImgMavenshop = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgMavenshop.svg";
const pmdImgVector4 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgVector4.svg";
const pmdImgGroup = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgGroup.svg";
const pmdImgVector5 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgVector5.svg";
const pmdImgVector6 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgVector6.svg";
const pmdImgGroup1 = "https://git-practice-llusbp5fx-prnjals-projects.vercel.app/images/pmd_imgGroup1.svg";

type PMD_ProvidersIconsProps = {
  className?: string;
  icon?: "Yes";
  type?: "Card" | "EMI" | "Netbanking" | "UPI" | "COD";
};

function PMD_ProvidersIcons({ className, icon = "Yes", type = "COD" }: PMD_ProvidersIconsProps) {
  const isCardAndYes = type === "Card" && icon === "Yes";
  const isEmiAndYes = type === "EMI" && icon === "Yes";
  const isNetbankingAndYes = type === "Netbanking" && icon === "Yes";
  const isUpiAndYes = type === "UPI" && icon === "Yes";
  return (
    <div className={className || "relative size-[24px]"} id={isUpiAndYes ? "node-5_9129" : isCardAndYes ? "node-5_9125" : isNetbankingAndYes ? "node-5_9122" : isEmiAndYes ? "node-5_9118" : "node-5_9105"}>
      {type === "COD" && icon === "Yes" && (
        <div className="-translate-x-1/2 -translate-y-1/2 absolute left-1/2 size-[16px] top-1/2" data-node-id="5:9106" data-name="chunk/money">
          <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgChunkMoney} />
        </div>
      )}
      {isEmiAndYes && (
        <div className="-translate-x-1/2 -translate-y-1/2 absolute left-1/2 size-[16px] top-1/2" data-node-id="5:9119" data-name="P">
          <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgP} />
        </div>
      )}
      {isNetbankingAndYes && (
        <div className="-translate-x-1/2 -translate-y-1/2 absolute left-1/2 size-[16px] top-1/2" data-node-id="5:9123" data-name="Netbanking">
          <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgNetbanking} />
        </div>
      )}
      {isCardAndYes && (
        <div className="-translate-x-1/2 -translate-y-1/2 absolute left-1/2 size-[16px] top-1/2" data-node-id="5:9126" data-name="Card">
          <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgCard} />
        </div>
      )}
      {isUpiAndYes && (
        <div className="-translate-x-1/2 -translate-y-1/2 absolute left-1/2 size-[16px] top-1/2" data-node-id="5:9130" data-name="UPI">
          <div className="absolute inset-[0_-0.19%_0_0]">
            <img alt="" className="block max-w-none size-full" src={pmdImgUpi} />
          </div>
        </div>
      )}
    </div>
  );
}

type PMD_ProviderIconProps = {
  className?: string;
  type?: "HDFC" | "Google Pay";
};

function PMD_ProviderIcon({ className, type = "HDFC" }: PMD_ProviderIconProps) {
  const isGooglePay = type === "Google Pay";
  return (
    <div className={className || "bg-[white] border border-[rgba(108,132,157,0.18)] border-solid relative rounded-[32px] size-[26px]"} id={isGooglePay ? "node-114_12726" : "node-114_12714"}>
      <div className={`absolute ${isGooglePay ? "left-[4px] mix-blend-darken size-[16px] top-[4px]" : "left-[5px] size-[14px] top-[5px]"}`} id={isGooglePay ? "node-114_12727" : "node-114_12715"} data-name="Image">
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <img alt="" className={`absolute max-w-none ${isGooglePay ? "left-[-15.64%] size-[131.28%] top-[-15.64%]" : "h-[131.29%] left-0 top-0 w-full"}`} src={isGooglePay ? pmdImgImage1 : pmdImgImage} />
        </div>
      </div>
    </div>
  );
}

type PMD_DeliveryProps = {
  className?: string;
  type?: ">1 delivery type";
};

function PMD_Delivery({ className, type = ">1 delivery type" }: PMD_DeliveryProps) {
  return (
    <div className={className || "content-stretch drop-shadow-[0px_0.5px_8px_rgba(25,40,57,0.02)] flex flex-col items-start overflow-clip relative rounded-[12px] w-[343px]"} data-node-id="305:5462">
      <div className="bg-[white] content-stretch flex items-center justify-between overflow-clip px-[16px] py-[12px] relative shrink-0 w-full" data-node-id="305:5418" data-name="Address Card">
        <div className="content-stretch flex flex-[1_0_0] gap-[16px] items-start min-w-px pr-[8px] relative" data-node-id="305:5420" data-name="Icon">
          <div className="h-[18px] relative shrink-0 w-[16px]" data-node-id="305:5421" data-name="Pad">
            <div className="absolute left-0 size-[16px] top-[2px]" data-node-id="305:5422" data-name="Address icons">
              <div className="-translate-x-1/2 absolute h-[15px] left-1/2 top-0 w-[14px]" data-node-id="I305:5422;3977:39988;38:16024" data-name="Icon">
                <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgIcon} />
              </div>
            </div>
          </div>
          <div className="[word-break:break-word] content-stretch flex flex-[1_0_0] flex-col gap-[6px] items-start justify-center min-w-px relative text-[13px] tracking-[0px] whitespace-nowrap" data-node-id="305:5423" data-name="Text">
            <p className="font-['Inter'] font-semibold leading-[18px] min-w-full overflow-hidden relative shrink-0 text-[color:#192839] text-ellipsis w-[min-content]" data-node-id="305:5424">
              5th Floor, Razorpay Arena Office, Adugodi, Koramangala, Bangalore - 560012. Karnataka, India
            </p>
            <p className="font-['Inter'] font-normal leading-[0] not-italic overflow-hidden relative shrink-0 text-[color:#40566d] text-ellipsis" data-node-id="305:5425">
              <span className="font-['Inter'] font-normal leading-[18px]">{`Viraj Duvedi, 9866743121 `}</span>
              <span className="font-['Inter'] font-normal leading-[18px] text-[rgba(108,132,157,0.32)]">•</span>
              <span className="font-['Inter'] font-normal leading-[18px]">{` Office`}</span>
            </p>
          </div>
        </div>
        <div className="overflow-clip relative shrink-0 size-[16px]" data-node-id="305:5426" data-name="arrow-right">
          <div className="absolute inset-[23.49%_33.33%_23.48%_34.26%]" data-node-id="I305:5426;65:835" data-name="Vector">
            <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgVector} />
          </div>
        </div>
      </div>
      <div className="bg-white border-[rgba(108,132,157,0.18)] border-solid border-t content-stretch flex flex-col gap-[12px] items-start pl-[16px] py-[12px] relative shrink-0 w-full" data-node-id="305:5427">
        <div className="content-stretch flex flex-col gap-[12px] items-start relative shrink-0 w-full" data-node-id="305:5428" data-name="Top">
          <div className="content-stretch flex gap-[16px] items-center relative shrink-0" data-node-id="305:5429" data-name="Top">
            <div className="content-stretch flex gap-[16px] items-center justify-center relative shrink-0" data-node-id="305:5431">
              <div className="relative shrink-0 size-[16px]" data-node-id="305:5432" data-name="Delivery">
                <div className="absolute h-[13px] left-0 top-[2px] w-[16px]" data-node-id="I305:5432;3977:59986;47:50982" data-name="Icon">
                  <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgIcon1} />
                </div>
              </div>
              <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] relative shrink-0 text-[13px] text-[color:#40566d] tracking-[0px] whitespace-nowrap" data-node-id="305:5433">
                <p className="leading-[18px]">Delivery options</p>
              </div>
            </div>
          </div>
        </div>
        <div className="content-stretch flex gap-[8px] items-start px-[32px] relative shrink-0 w-full" data-node-id="305:5435" data-name="Delivery ooptions">
          <div className="border-2 border-[rgba(48,94,255,0.18)] border-solid content-stretch flex flex-col items-start relative rounded-[8px] shrink-0" data-node-id="305:5436" data-name="Delivery options">
            <div className="bg-[white] border border-[#305eff] border-solid content-stretch flex flex-col gap-[6px] items-center justify-center overflow-clip p-[8px] relative rounded-[8px] shrink-0 w-full" data-node-id="305:5437" data-name="Delivery options">
              <div className="content-stretch flex gap-[8px] items-start relative shrink-0" data-node-id="305:5438" data-name="Top">
                <div className="content-stretch flex items-center relative rounded-tl-[12px] rounded-tr-[12px] shrink-0" data-node-id="305:5439" data-name="Login">
                  <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] overflow-hidden relative shrink-0 text-[13px] text-[color:#192839] text-ellipsis tracking-[0px] whitespace-nowrap" data-node-id="305:5440">
                    <p className="leading-[18px] overflow-hidden text-ellipsis">Thu, Jul 18</p>
                  </div>
                </div>
                <div className="content-stretch flex h-[18px] items-center justify-center px-[4px] py-px relative rounded-[4px] shrink-0" data-node-id="305:5443" data-name="Cost">
                  <p className="[word-break:break-word] font-['Inter'] font-semibold leading-[17px] relative shrink-0 text-[#006c36] text-[length:12px] tracking-[-0.156px] whitespace-nowrap" data-node-id="305:5444">
                    FREE
                  </p>
                </div>
              </div>
            </div>
          </div>
          <div className="content-stretch flex flex-col items-start relative rounded-[8px] shrink-0" data-node-id="305:5446" data-name="Delivery options">
            <div className="bg-[white] border border-[#cbd5e2] border-solid content-stretch flex flex-col gap-[6px] items-center justify-center overflow-clip p-[8px] relative rounded-[8px] shrink-0" data-node-id="305:5447" data-name="Delivery options">
              <div className="content-stretch flex gap-[8px] items-start relative shrink-0" data-node-id="305:5448" data-name="Top">
                <div className="content-stretch flex items-center relative rounded-tl-[12px] rounded-tr-[12px] shrink-0" data-node-id="305:5449" data-name="Login">
                  <div className="[word-break:break-word] flex flex-col font-['Inter'] font-normal justify-center leading-[0] overflow-hidden relative shrink-0 text-[13px] text-[color:#40566d] text-ellipsis tracking-[0px] whitespace-nowrap" data-node-id="305:5450">
                    <p className="leading-[18px] overflow-hidden text-ellipsis">Tue, Jul 16</p>
                  </div>
                </div>
                <div className="bg-[#2950da] content-stretch flex h-[18px] items-start pt-[2px] px-[6px] relative rounded-[4px] shrink-0" data-node-id="305:5453" data-name="Cost">
                  <p className="[word-break:break-word] font-['Inter'] font-semibold leading-[14px] relative shrink-0 text-[length:10px] text-white tracking-[0px] whitespace-nowrap" data-node-id="I305:5453;2034:19043">
                    ₹129
                  </p>
                </div>
              </div>
            </div>
          </div>
          <div className="content-stretch flex flex-col items-start relative rounded-[8px] shrink-0" data-node-id="458:4903" data-name="Delivery options">
            <div className="bg-[white] border border-[#cbd5e2] border-solid content-stretch flex flex-col gap-[6px] items-center justify-center overflow-clip p-[8px] relative rounded-[8px] shrink-0" data-node-id="458:4904" data-name="Delivery options">
              <div className="content-stretch flex gap-[8px] items-start relative shrink-0" data-node-id="458:4905" data-name="Top">
                <div className="content-stretch flex items-center relative rounded-tl-[12px] rounded-tr-[12px] shrink-0" data-node-id="458:4906" data-name="Login">
                  <div className="[word-break:break-word] flex flex-col font-['Inter'] font-normal justify-center leading-[0] overflow-hidden relative shrink-0 text-[13px] text-[color:#40566d] text-ellipsis tracking-[0px] whitespace-nowrap" data-node-id="458:4907">
                    <p className="leading-[18px] overflow-hidden text-ellipsis">Wed, Jul 16</p>
                  </div>
                </div>
                <div className="bg-[var(--checkout-surface-blue,#2950da)] content-stretch flex h-[18px] items-start pt-[2px] px-[6px] relative rounded-[4px] shrink-0" data-node-id="458:4910" data-name="Cost">
                  <p className="[word-break:break-word] font-['Inter'] font-semibold leading-[14px] relative shrink-0 text-[length:10px] text-white tracking-[0px] whitespace-nowrap" data-node-id="I458:4910;2034:19043">
                    ₹129
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

type PMD_CouponsProps = {
  className?: string;
  type?: "1";
};

function PMD_Coupons({ className, type = "1" }: PMD_CouponsProps) {
  return (
    <div className={className || "content-stretch drop-shadow-[0px_0.5px_8px_rgba(25,40,57,0.02)] flex flex-col items-start overflow-clip relative rounded-[12px] w-[343px]"} data-node-id="305:5246">
      <div className="bg-white content-stretch flex items-center justify-center overflow-clip pl-[16px] py-[12px] relative shrink-0 w-full" data-node-id="305:5202" data-name="Coupons">
        <div className="content-stretch flex flex-[1_0_0] items-center min-w-px relative" data-node-id="305:5203" data-name="Body">
          <div className="content-stretch flex flex-[1_0_0] gap-[16px] items-center min-w-px relative" data-node-id="305:5204" data-name="LHS">
            <div className="relative shrink-0 size-[15.959px]" data-node-id="305:5205" data-name="Star glass">
              <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgStarGlass} />
              <div className="absolute left-[3.4px] size-[9.063px] top-[3.45px]" data-node-id="305:5213" data-name="chunk/checkmark">
                <div className="absolute inset-[18.56%_9.19%_21.5%_9.19%]" data-node-id="I305:5213;43:50041" data-name="Icon">
                  <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgIcon2} />
                </div>
              </div>
            </div>
            <div className="content-stretch flex flex-[1_0_0] flex-col gap-[4px] items-start min-w-px relative" data-node-id="305:5214" data-name="Text">
              <div className="[word-break:break-word] flex flex-col font-['Inter'] font-semibold justify-center leading-[0] min-w-full overflow-hidden relative shrink-0 text-[13px] text-[color:#192839] text-ellipsis tracking-[0px] w-[min-content] whitespace-nowrap" data-node-id="305:5215">
                <p className="leading-[18px] overflow-hidden text-ellipsis">Save ₹400 with BINGE50</p>
              </div>
              <div className="content-stretch flex items-center relative shrink-0" data-node-id="305:5216" data-name="Frame">
                <div className="[word-break:break-word] flex flex-col font-['Inter'] font-normal justify-center leading-[0] relative shrink-0 text-[13px] text-[color:#40566d] tracking-[0px] whitespace-nowrap" data-node-id="305:5217">
                  <p className="leading-[18px]">{`View all coupons & offers`}</p>
                </div>
                <div className="overflow-clip relative shrink-0 size-[16px]" data-node-id="305:5218" data-name="arrow-right">
                  <div className="absolute inset-[23.49%_33.33%_23.48%_34.26%]" data-node-id="I305:5218;65:835" data-name="Vector">
                    <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgVector} />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="flex flex-row items-center self-stretch">
          <div className="content-stretch flex h-full items-center px-[16px] py-[4px] relative rounded-[8px] shrink-0" data-node-id="305:5219" data-name="Apply">
            <div className="[word-break:break-word] flex flex-col font-['Inter'] font-semibold justify-center leading-[0] relative shrink-0 text-[13px] text-[color:var(--checkout-surface-blue,#2950da)] text-center tracking-[0px] whitespace-nowrap" data-node-id="305:5220">
              <p className="leading-[18px]">Apply</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

type PMD_OrderSummaryProps = {
  className?: string;
  noOfItems?: "5";
};

function PMD_OrderSummary({ className, noOfItems = "5" }: PMD_OrderSummaryProps) {
  return (
    <div className={className || "bg-[#e6ecfc] content-stretch flex flex-col items-start overflow-clip relative rounded-[12px] shadow-[0px_0.5px_16px_0px_rgba(25,40,57,0.02)] w-[343px]"} data-node-id="305:6447">
      <div className="bg-white content-stretch flex flex-col gap-[12px] items-start px-[16px] py-[12px] relative rounded-bl-[12px] rounded-br-[12px] shrink-0 w-full" data-node-id="571:4467">
        <div className="content-stretch flex flex-col gap-[8px] items-start relative shrink-0 w-full" data-node-id="305:6448">
          <div className="content-stretch flex flex-col items-start relative shrink-0 w-full" data-node-id="305:6449" data-name="Title">
            <div className="content-stretch flex items-center justify-between relative shrink-0 w-full" data-node-id="305:6450" data-name="Frame">
              <div className="content-stretch flex items-center relative shrink-0" data-node-id="305:6451">
                <div className="[word-break:break-word] content-stretch flex gap-[4px] items-center relative shrink-0 w-[253.5px] whitespace-nowrap" data-node-id="305:6452" data-name="LHS">
                  <p className="font-['Inter'] font-medium leading-[20px] not-italic relative shrink-0 text-[13px] text-[color:#40566d]" data-node-id="305:6453">{`Order Summary `}</p>
                  <div className="flex flex-col font-['Inter'] font-medium justify-center leading-[0] relative shrink-0 text-[color:#768ea7] text-[length:12px] tracking-[-0.156px]" data-node-id="305:6454">
                    <p className="leading-[17px]">•</p>
                  </div>
                  <div className="flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[11px] text-[color:#768ea7]" data-node-id="305:6455">
                    <p className="leading-[18px]">6 Items</p>
                  </div>
                </div>
              </div>
              <div className="overflow-clip relative shrink-0 size-[16px]" data-node-id="305:6456" data-name="arrow-right">
                <div className="absolute inset-[23.49%_33.33%_23.48%_34.26%]" data-node-id="I305:6456;65:835" data-name="Vector">
                  <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgVector} />
                </div>
              </div>
            </div>
          </div>
          <div className="content-stretch flex items-center justify-between relative shrink-0 w-full" data-node-id="305:6457" data-name="+Price">
            <div className="content-stretch flex items-start relative shrink-0" data-node-id="305:6458" data-name="Frame">
              <div className="bg-[white] border-[1.114px] border-[rgba(108,132,157,0.18)] border-solid mr-[-7.459px] overflow-clip relative rounded-[32px] shrink-0 size-[40px]" data-node-id="305:6459" data-name="Frame">
                <div className="-translate-x-1/2 -translate-y-1/2 absolute h-[27.843px] left-[calc(50%+0.21px)] top-[calc(50%+0.05px)] w-[24.832px]" data-node-id="305:6460" data-name="Image">
                  <div className="absolute inset-0 overflow-hidden pointer-events-none">
                    <img alt="" className="absolute h-full left-[-45.77%] max-w-none top-0 w-[179.41%]" src={pmdImgImage2} />
                  </div>
                </div>
              </div>
              <div className="bg-[white] border-[1.114px] border-[rgba(108,132,157,0.18)] border-solid mr-[-7.459px] overflow-clip relative rounded-[32px] shrink-0 size-[40px]" data-node-id="305:6461" data-name="Frame">
                <div className="-translate-x-1/2 -translate-y-1/2 absolute left-[calc(50%+0.05px)] size-[23.389px] top-[calc(50%+0.05px)]" data-node-id="305:6462" data-name="Image">
                  <img alt="" className="absolute inset-0 max-w-none object-cover pointer-events-none size-full" src={pmdImgImage3} />
                </div>
              </div>
              <div className="bg-[white] border-[1.114px] border-[rgba(108,132,157,0.18)] border-solid mr-[-7.459px] overflow-clip relative rounded-[32px] shrink-0 size-[40px]" data-node-id="305:6463" data-name="Frame">
                <div className="-translate-x-1/2 -translate-y-1/2 absolute h-[30.628px] left-1/2 top-[calc(50%-0.79px)] w-[29.976px]" data-node-id="305:6464" data-name="Image">
                  <div className="absolute inset-0 overflow-hidden pointer-events-none">
                    <img alt="" className="absolute h-[99.74%] left-[-19.57%] max-w-none top-0 w-[139.13%]" src={pmdImgImage4} />
                  </div>
                </div>
              </div>
              <div className="bg-[white] border-[1.114px] border-[rgba(108,132,157,0.18)] border-solid mr-[-7.459px] overflow-clip relative rounded-[32px] shrink-0 size-[40px]" data-node-id="305:6465" data-name="Frame">
                <div className="-translate-x-1/2 -translate-y-1/2 absolute left-[calc(50%+0.05px)] size-[27.843px] top-[calc(50%+0.05px)]" data-node-id="305:6466" data-name="Image">
                  <img alt="" className="absolute inset-0 max-w-none object-cover pointer-events-none size-full" src={pmdImgImage5} />
                </div>
              </div>
              <div className="bg-[white] border-[1.114px] border-[rgba(108,132,157,0.18)] border-solid overflow-clip relative rounded-[32px] shrink-0 size-[40px]" data-node-id="305:6467" data-name="Frame">
                <div className="-translate-x-1/2 -translate-y-1/2 absolute h-[4.455px] left-[calc(50%+0.05px)] top-[calc(50%+0.05px)] w-[15.592px]" data-node-id="305:6468" data-name="Frame">
                  <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgFrame} />
                </div>
              </div>
            </div>
            <div className="[word-break:break-word] content-stretch flex flex-col gap-[4px] items-end relative shrink-0 w-[89px] whitespace-nowrap" data-node-id="305:6472">
              <div className="content-stretch flex gap-[4px] items-center justify-end leading-[0] relative shrink-0 tracking-[0px] w-full" data-node-id="305:6473">
                <div className="flex flex-col font-['Inter'] font-normal justify-center relative shrink-0 text-[11px] text-[color:#768ea7]" data-node-id="305:6474">
                  <p className="[text-decoration-skip-ink:none] [text-underline-position:from-font] decoration-from-font decoration-solid leading-[18px] line-through">₹4560</p>
                </div>
                <div className="flex flex-col font-['Inter'] font-semibold justify-center relative shrink-0 text-[14px] text-[color:#192839]" data-node-id="305:6475">
                  <p className="leading-[18px]">₹4560</p>
                </div>
              </div>
              <p className="font-['Inter'] font-medium leading-[18px] not-italic relative shrink-0 text-[11px] text-[color:#006c36]" data-node-id="305:6476">
                Saved ₹100
              </p>
            </div>
          </div>
        </div>
        <div className="content-stretch flex gap-[12px] items-start pt-[4px] relative shrink-0 w-full" data-node-id="305:6479">
          <div className="bg-[#f8fafc] border border-[#cbd5e2] border-solid content-stretch flex gap-[6px] h-[34px] items-center px-[8px] relative rounded-[8px] shrink-0" data-node-id="305:6480" data-name="Pills">
            <div className="relative rounded-[27.991px] shrink-0 size-[12px]" data-node-id="305:6563" data-name="Coupon icon">
              <div className="-translate-x-1/2 -translate-y-1/2 absolute left-1/2 size-[11.663px] top-1/2" data-node-id="305:6564" data-name="chunk/circle-checkmark">
                <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgChunkCircleCheckmark} />
              </div>
            </div>
            <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] overflow-hidden relative shrink-0 text-[11px] text-[color:#40566d] text-ellipsis tracking-[0px] whitespace-nowrap" data-node-id="305:6483">
              <p className="leading-[18px] overflow-hidden text-ellipsis">GSTIN 22AAAAA0000A1Z5</p>
            </div>
          </div>
          <div className="bg-[#f8fafc] border border-[#cbd5e2] border-solid content-stretch flex gap-[6px] h-[34px] items-center px-[8px] relative rounded-[8px] shrink-0" data-node-id="305:6484" data-name="Pills">
            <div className="relative rounded-[27.991px] shrink-0 size-[12px]" data-node-id="305:6485" data-name="Coupon icon">
              <div className="-translate-x-1/2 -translate-y-1/2 absolute left-1/2 size-[11.663px] top-1/2" data-node-id="305:6486" data-name="chunk/scribble">
                <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgChunkScribble} />
              </div>
            </div>
            <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] overflow-hidden relative shrink-0 text-[11px] text-[color:#40566d] text-ellipsis tracking-[0px] whitespace-nowrap" data-node-id="305:6487">
              <p className="[text-decoration-skip-ink:none] decoration-[10%] decoration-dotted leading-[18px] overflow-hidden text-ellipsis underline">Please leave the pa...</p>
            </div>
          </div>
        </div>
      </div>
      <div className="bg-[#e6ecfc] content-stretch flex flex-col gap-[8px] items-start px-[16px] py-[8px] relative rounded-bl-[12px] rounded-br-[12px] shrink-0 w-[343px]" data-node-id="571:4752" data-name="Coupon Widget">
        <div className="content-stretch flex h-[20px] items-center relative shrink-0 w-full" data-node-id="571:4753" data-name="Body">
          <div className="content-stretch flex gap-[8px] items-center relative shrink-0 w-[312px]" data-node-id="571:4754">
            <div className="overflow-clip relative shrink-0 size-[16.097px]" data-node-id="571:4755" data-name="Offer">
              <div className="absolute inset-[8.33%]" data-node-id="571:4756" data-name="Glyph">
                <div className="-translate-x-1/2 -translate-y-1/2 absolute contents left-1/2 top-1/2" data-node-id="571:4757">
                  <div className="absolute contents left-0 top-0" data-node-id="571:4758">
                    <div className="absolute contents left-0 top-0" data-node-id="571:4759">
                      <div className="absolute left-0 size-[13.414px] top-0" data-node-id="571:4760">
                        <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgEllipse2122} />
                      </div>
                      <div className="absolute left-0 size-[13.414px] top-0" data-node-id="571:4761">
                        <div className="absolute bottom-0 left-1/2 right-0 top-0">
                          <img alt="" className="block max-w-none size-full" src={pmdImgEllipse2123} />
                        </div>
                      </div>
                    </div>
                    <div className="absolute contents left-[1.29px] top-[1.29px]" data-node-id="571:4762">
                      <div className="absolute contents left-[1.29px] top-[1.29px]" data-node-id="571:4763">
                        <div className="absolute flex items-center justify-center left-[1.29px] size-[10.838px] top-[1.29px]">
                          <div className="-scale-y-100 flex-none rotate-180">
                            <div className="relative size-[10.838px]" data-node-id="571:4764">
                              <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgEllipse2124} />
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="absolute contents left-[4.09px] top-[1.69px]" data-node-id="571:4765">
                    <div className="absolute contents left-[4.42px] top-[4.12px]" data-node-id="571:4766">
                      <div className="absolute contents left-[4.42px] top-[4.12px]" data-node-id="571:4767">
                        <div className="absolute h-[6.986px] left-[4.54px] top-[4.12px] w-[4.887px]" data-node-id="571:4768" data-name="₹">
                          <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImg} />
                        </div>
                        <div className="absolute h-[6.6px] left-[4.42px] top-[4.5px] w-[4.454px]" data-node-id="571:4769" data-name="₹">
                          <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImg1} />
                        </div>
                      </div>
                    </div>
                    <div className="absolute inset-[12.58%_27.87%_64.97%_30.46%]" data-node-id="571:4770">
                      <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgGroup1321316150} />
                    </div>
                  </div>
                  <div className="absolute h-[10.838px] left-[1.24px] top-[1.33px] w-[5.768px]" data-node-id="571:4773" data-name="Subtract">
                    <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgSubtract} />
                  </div>
                  <div className="absolute flex h-[10.838px] items-center justify-center left-[6.52px] top-[1.33px] w-[5.644px]">
                    <div className="-scale-y-100 flex-none rotate-180">
                      <div className="h-[10.838px] relative w-[5.644px]" data-node-id="571:4776" data-name="Subtract">
                        <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgSubtract1} />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <div className="-translate-x-1/2 -translate-y-1/2 absolute left-1/2 size-[15.704px] top-1/2" data-node-id="571:4779" data-name="Glyph">
                <div className="-translate-x-1/2 -translate-y-1/2 absolute contents left-1/2 top-1/2" data-node-id="571:4780">
                  <div className="absolute contents left-0 top-0" data-node-id="571:4781">
                    <div className="absolute left-0 size-[15.704px] top-0" data-node-id="571:4782">
                      <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgGroup1321316133} />
                    </div>
                    <div className="absolute contents left-[1.51px] top-[1.51px]" data-node-id="571:4785">
                      <div className="absolute flex items-center justify-center left-[1.51px] size-[12.688px] top-[1.51px]">
                        <div className="-scale-y-100 flex-none rotate-180">
                          <div className="relative size-[12.688px]" data-node-id="571:4786">
                            <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgGroup1321316135} />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="absolute contents left-[4.78px] top-[1.98px]" data-node-id="571:4788">
                    <div className="absolute contents left-[5.17px] top-[4.82px]" data-node-id="571:4789">
                      <div className="absolute h-[8.178px] left-[5.17px] top-[4.82px] w-[5.867px]" data-node-id="571:4790">
                        <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgGroup1321316146} />
                      </div>
                    </div>
                    <div className="absolute inset-[12.58%_27.87%_64.97%_30.46%]" data-node-id="571:4793">
                      <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgGroup1321316151} />
                    </div>
                  </div>
                  <div className="absolute h-[12.688px] left-[1.46px] top-[1.56px] w-[6.747px]" data-node-id="571:4796" data-name="Subtract">
                    <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgSubtract2} />
                  </div>
                  <div className="absolute flex h-[12.688px] items-center justify-center left-[7.64px] top-[1.56px] w-[6.591px]">
                    <div className="-scale-y-100 flex-none rotate-180">
                      <div className="h-[12.688px] relative w-[6.591px]" data-node-id="571:4799" data-name="Subtract">
                        <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgSubtract3} />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div className="h-[20px] overflow-clip relative shrink-0 w-[272px]" data-node-id="571:4802" data-name="Animation 1 liner">
              <div className="absolute content-stretch flex flex-col h-[20px] items-start justify-center left-0 top-0" data-node-id="571:4803" data-name="Component 26/1">
                <div className="content-stretch flex items-center relative shrink-0" data-node-id="571:4804">
                  <div className="content-stretch flex items-center relative shrink-0" data-node-id="571:4805">
                    <p className="[word-break:break-word] font-['Inter'] font-medium leading-[0] not-italic relative shrink-0 text-[0px] text-[color:#192839] whitespace-nowrap" data-node-id="571:4806">
                      <span className="leading-[20px] text-[11px]">{`Razorpay `}</span>
                      <span className="[text-decoration-skip-ink:none] decoration-[10%] decoration-dotted leading-[20px] text-[11px] underline">Money Back Promise</span>
                      <span className="leading-[20px] text-[11px]">{` included`}</span>
                    </p>
                  </div>
                </div>
              </div>
              <div className="absolute content-stretch flex flex-col h-[20px] items-start justify-center left-0 top-[110px]" data-node-id="571:4807" data-name="Component 26/3">
                <div className="content-stretch flex items-center relative shrink-0" data-node-id="I571:4807;7784:20662">
                  <div className="content-stretch flex items-center relative shrink-0" data-node-id="I571:4807;7784:20663">
                    <p className="[word-break:break-word] font-['Inter'] font-medium leading-[20px] not-italic relative shrink-0 text-[14px] text-[color:#192839] whitespace-nowrap" data-node-id="I571:4807;7784:20664">{`Money Back Promise at ₹100 `}</p>
                  </div>
                </div>
              </div>
              <div className="absolute content-stretch flex flex-col items-start justify-center left-0 top-[56px]" data-node-id="571:4808" data-name="Component 26/2">
                <div className="content-stretch flex items-center relative shrink-0" data-node-id="I571:4808;7784:20658">
                  <div className="content-stretch flex items-center relative shrink-0" data-node-id="I571:4808;7784:20659">
                    <p className="[word-break:break-word] font-['Inter'] font-medium leading-[18px] not-italic relative shrink-0 text-[14px] text-[color:#192839] whitespace-nowrap" data-node-id="I571:4808;7784:20660">
                      Powered by Razorpay Club
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

type PMD_RtbIconProps = {
  className?: string;
  size?: "16" | "24";
};

function PMD_RtbIcon({ className, size = "16" }: PMD_RtbIconProps) {
  const is16 = size === "16";
  const is24 = size === "24";
  return (
    <div className={className || `relative ${is24 ? "overflow-clip size-[24px]" : "size-[16px]"}`} id={is24 ? "node-5_8632" : "node-5_8629"}>
      {is16 && (
        <>
          <div className="-translate-x-1/2 -translate-y-1/2 absolute h-[16px] left-1/2 top-1/2 w-[12.5px]" data-node-id="5:8630" data-name="Shield">
            <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgShield} />
          </div>
          <div className="-translate-x-1/2 -translate-y-1/2 absolute h-[8px] left-1/2 top-[calc(50%-1.18px)] w-[7px]" data-node-id="5:8631" data-name="RZP logo">
            <div className="absolute inset-[-21.86%_-24.98%]">
              <img alt="" className="block max-w-none size-full" src={pmdImgRzpLogo} />
            </div>
          </div>
        </>
      )}
      {is24 && (
        <div className="-translate-x-1/2 -translate-y-1/2 absolute h-[20px] left-1/2 top-1/2 w-[15.738px]" data-node-id="5:8633" data-name="RTB logo">
          <div className="absolute inset-[-1.25%_-1.67%_-1.25%_0]">
            <img alt="" className="block max-w-none size-full" src={pmdImgRtbLogo} />
          </div>
        </div>
      )}
    </div>
  );
}

function PaymentMethodsDefault() {
  return (
    <div className="overflow-clip relative rounded-[12px] size-full" data-node-id="3624:20541" style={{ backgroundImage: "linear-gradient(90deg, rgb(41, 80, 218) 0%, rgb(41, 80, 218) 100%), linear-gradient(90deg, rgb(255, 255, 255) 0%, rgb(255, 255, 255) 100%)" }} data-name="2">
      <div className="absolute content-stretch flex flex-col h-[1497px] items-start left-0 top-[-731.28px] w-[375px]" data-node-id="3624:20542" data-name="Container">
        <div className="content-stretch flex h-[40px] items-end relative shrink-0 w-full" data-node-id="3624:20543" data-name="Status bar">
          <div className="content-stretch flex flex-[1_0_0] h-[40px] items-center justify-between min-w-px px-[16px] relative" data-node-id="I3624:20543;266:1499" data-name="Status">
            <div className="content-stretch flex gap-[8px] h-full items-center relative shrink-0 w-[128px]" data-node-id="I3624:20543;266:1499;266:1640" data-name="Time & Date">
              <div className="[word-break:break-word] flex flex-col font-['Inter'] font-normal font-normal justify-center leading-[0] relative shrink-0 text-[14px] text-[color:white] tracking-[0.25px] whitespace-nowrap" data-node-id="I3624:20543;266:1499;266:1641" style={{ fontVariationSettings: '"wdth" 100' }}>
                <p className="leading-[20px]">9:30</p>
              </div>
            </div>
            <div className="content-stretch flex items-center justify-end relative shrink-0" data-node-id="I3624:20543;266:1499;266:1643" data-name="Status Icons">
              <div className="content-stretch flex items-start relative shrink-0" data-node-id="I3624:20543;266:1499;266:1644" data-name="Wi-Fi Network">
                <div className="mr-[-2px] overflow-clip relative shrink-0 size-[16px]" data-node-id="I3624:20543;266:1499;266:1645" data-name="Wifi">
                  <div className="absolute inset-[18.5%_4.17%_16.67%_4.17%]" data-node-id="I3624:20543;266:1499;266:1645;346:8257" data-name="Vector">
                    <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgVector1} />
                  </div>
                </div>
                <div className="overflow-clip relative shrink-0 size-[16px]" data-node-id="I3624:20543;266:1499;266:1646" data-name="Signal">
                  <div className="absolute inset-[8.33%]" data-node-id="I3624:20543;266:1499;266:1646;339:8061" data-name="Vector">
                    <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgVector2} />
                  </div>
                </div>
              </div>
              <div className="content-stretch flex gap-[2px] h-[52px] items-center relative shrink-0" data-node-id="I3624:20543;266:1499;266:1647" data-name="Battery">
                <div className="overflow-clip relative shrink-0 size-[16px]" data-node-id="I3624:20543;266:1499;266:1648" data-name="Battery">
                  <div className="-translate-x-1/2 -translate-y-1/2 absolute h-[14.167px] left-1/2 top-1/2 w-[8.5px]" data-node-id="I3624:20543;266:1499;266:1648;348:8871" data-name="Base">
                    <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgBase} />
                  </div>
                </div>
              </div>
            </div>
            <div className="-translate-x-1/2 absolute left-1/2 size-[24px] top-[8px]" data-node-id="I3624:20543;266:1499;266:1650" data-name="Camera">
              <div className="-translate-x-1/2 -translate-y-1/2 absolute bg-[var(--camera,#2e2e2e)] left-1/2 rounded-[100px] size-[24px] top-1/2" data-node-id="I3624:20543;266:1499;266:1651" data-name="Camera" />
            </div>
          </div>
        </div>
        <div className="bg-[#2950da] h-[66px] overflow-clip relative shrink-0 w-full" data-node-id="3624:20544" data-name="Chrome toolbar">
          <div className="-translate-y-1/2 absolute left-[12px] size-[24px] top-1/2" data-node-id="I3624:20544;3:169" data-name="Home">
            <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgHome} />
          </div>
          <div className="absolute inset-[43.94%_87.78%_43.94%_10%]" data-node-id="I3624:20544;3:171" data-name="Spacer - 8px" />
          <div className="absolute bg-[rgba(255,255,255,0.1)] content-stretch flex gap-[8px] items-center left-[44px] px-[11px] py-[9px] right-[84px] rounded-[17px] top-[16px]" data-node-id="I3624:20544;3:172" data-name="Address Field">
            <div className="overflow-clip relative shrink-0 size-[16px]" data-node-id="I3624:20544;3:177" data-name="Lock">
              <div className="absolute h-[11px] left-[4px] top-[3px] w-[8px]" data-node-id="I3624:20544;3:178" data-name="Lock">
                <div className="absolute inset-[-3.18%_0_0_0]">
                  <img alt="" className="block max-w-none size-full" src={pmdImgLock} />
                </div>
              </div>
            </div>
            <div className="flex flex-row items-center self-stretch">
              <div className="[word-break:break-word] content-stretch flex font-['Inter'] font-medium font-medium h-full items-center leading-[0] relative shrink-0 text-[10px] whitespace-nowrap" data-node-id="I3624:20544;3:174" data-name="Address">
                <div className="flex flex-col justify-center relative shrink-0 text-white" data-node-id="I3624:20544;3:175" style={{ fontVariationSettings: '"wdth" 100' }}>
                  <p className="leading-[13px]">Razorpay.com</p>
                </div>
                <div className="flex flex-col justify-center relative shrink-0 text-[rgba(255,255,255,0.6)]" data-node-id="I3624:20544;3:176" style={{ fontVariationSettings: '"wdth" 100' }}>
                  <p className="leading-[13px]">/Viraj</p>
                </div>
              </div>
            </div>
          </div>
          <div className="absolute inset-[43.94%_18.89%_43.94%_76.67%]" data-node-id="I3624:20544;3:181" data-name="Spacer -  16px" />
          <div className="-translate-y-1/2 absolute overflow-clip right-[52px] size-[16px] top-1/2" data-node-id="I3624:20544;3:182" data-name="Tabs">
            <div className="absolute border-[1.5px] border-solid border-white inset-0 rounded-[5px]" data-node-id="I3624:20544;3:183" data-name="Rectangle" />
            <div className="-translate-x-1/2 -translate-y-1/2 [word-break:break-word] absolute flex flex-col font-['Inter'] font-bold font-bold justify-center leading-[0] left-1/2 size-[16px] text-[10px] text-center text-white top-1/2" data-node-id="I3624:20544;3:184" style={{ fontVariationSettings: '"wdth" 100' }}>
              <p className="leading-[normal]">1</p>
            </div>
          </div>
          <div className="absolute inset-[43.94%_10%_43.94%_85.56%]" data-node-id="I3624:20544;3:185" data-name="Spacer -  16px" />
          <div className="-translate-y-1/2 absolute right-[12px] size-[24px] top-1/2" data-node-id="I3624:20544;3:186" data-name="More">
            <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgMore} />
          </div>
        </div>
        <div className="content-stretch flex items-center justify-center overflow-clip pl-[24px] pr-[16px] py-[16px] relative shrink-0 w-full" data-node-id="3624:20545" data-name="Language change">
          <div className="content-stretch flex flex-[1_0_0] gap-[8px] items-center min-w-px relative" data-node-id="3624:20546" data-name="LHS">
            <div className="overflow-clip relative shrink-0 size-[24px]" data-node-id="3624:20547" data-name="arrow-left">
              <div className="absolute inset-[17.59%_16.67%]" data-node-id="I3624:20547;65:825" data-name="Vector">
                <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgVector3} />
              </div>
            </div>
            <div className="content-stretch flex flex-col gap-[4px] items-start justify-center relative shrink-0" data-node-id="3624:20548" data-name="Logos">
              <div className="content-stretch flex gap-[4px] items-center relative shrink-0" data-node-id="I3624:20548;3:3900" data-name="Logo + RTB">
                <div className="h-[27px] relative shrink-0 w-[148.253px]" data-node-id="I3624:20548;294:7539" data-name="mavenshop">
                  <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgMavenshop} />
                </div>
                <PMD_RtbIcon className="overflow-clip relative shrink-0 size-[24px]" size="24" />
              </div>
            </div>
          </div>
        </div>
        <div className="bg-[#173087] content-stretch flex flex-col h-[1332px] items-start overflow-clip relative rounded-[12px] shrink-0" data-node-id="3624:20549" data-name="Notification banner">
          <div className="content-stretch flex flex-col items-center justify-center px-[24px] relative rounded-tl-[12px] rounded-tr-[12px] shrink-0 w-[375px]" data-node-id="3624:20550" data-name="Container">
            <div className="content-stretch flex flex-col h-[36px] items-center justify-center overflow-clip px-[24px] py-[8px] relative rounded-tl-[12px] rounded-tr-[12px] shrink-0 w-full" data-node-id="3624:20551" data-name="Banner">
              <div className="content-stretch flex items-center justify-center relative shrink-0 w-full" data-node-id="3624:20552" data-name="Body">
                <div className="[word-break:break-word] flex flex-[1_0_0] flex-col font-['Inter'] font-medium justify-end leading-[0] min-w-px not-italic relative text-[13px] text-center text-white" data-node-id="3624:20553">
                  <p className="leading-[18px]">🪔 Diwali sale Flat 10% Off</p>
                </div>
              </div>
            </div>
          </div>
          <div className="bg-[white] content-stretch flex flex-col h-[1296px] items-start overflow-clip relative rounded-tl-[12px] rounded-tr-[12px] shrink-0" data-node-id="3624:20554" data-name="White">
            <div className="bg-[#f5f5f5] flex-[1_0_0] min-h-px overflow-clip relative rounded-tl-[12px] rounded-tr-[12px] w-[375px]" data-node-id="3624:20555" data-name="Container">
              <div className="absolute content-stretch flex flex-col items-center left-0 py-[16px] top-[-3.29px] w-[375px]" data-node-id="3624:20556">
                <div className="content-stretch flex flex-col gap-[16px] items-center relative shrink-0 w-full" data-node-id="3624:20557">
                  <div className="content-stretch flex flex-col gap-[12px] items-start relative shrink-0 w-[343px]" data-node-id="3624:20558" data-name="Multi ship">
                    <PMD_OrderSummary className="bg-[#e6ecfc] content-stretch flex flex-col items-start overflow-clip relative rounded-[12px] shadow-[0px_0.5px_16px_0px_rgba(25,40,57,0.02)] shrink-0 w-[343px]" />
                    <PMD_Coupons className="content-stretch drop-shadow-[0px_0.5px_8px_rgba(25,40,57,0.02)] flex flex-col items-start overflow-clip relative rounded-[12px] shrink-0 w-[343px]" />
                    <PMD_Delivery className="content-stretch drop-shadow-[0px_0.5px_8px_rgba(25,40,57,0.02)] flex flex-col items-start overflow-clip relative rounded-[12px] shrink-0 w-[343px]" />
                  </div>
                  <div className="content-stretch flex flex-col gap-[16px] items-start pb-[80px] relative shrink-0 w-full" data-node-id="3624:20562" data-name="All options">
                    <div className="content-stretch flex flex-col gap-[12px] items-start px-[16px] relative shrink-0 w-[375px]" data-node-id="3624:20563" data-name="Pad">
                      <p className="[word-break:break-word] font-['Inter'] font-medium leading-[20px] not-italic relative shrink-0 text-[13px] text-[color:#40566d] whitespace-nowrap" data-node-id="3624:20564">
                        Payment offers
                      </p>
                      <div className="content-stretch flex gap-[8px] items-start relative shrink-0 w-full" data-node-id="3624:20565" data-name="Offer options">
                        <div className="bg-gradient-to-r content-stretch flex flex-[1_0_0] from-white gap-[8px] items-center min-w-px pl-[4px] pr-[12px] py-[4px] relative rounded-[32px] to-white" data-node-id="I3624:20565;343:19886" data-name="Pills">
                          <div className="bg-[white] border-[0.5px] border-[rgba(108,132,157,0.18)] border-solid relative rounded-[32px] shrink-0 size-[26px]" data-node-id="I3624:20565;343:19886;314:29919" data-name="Provider Icon">
                            <div className="absolute left-[4.5px] mix-blend-darken size-[16px] top-[4.5px]" data-node-id="I3624:20565;343:19886;314:29919;127:14129" data-name="Image">
                              <div className="absolute inset-0 overflow-hidden pointer-events-none">
                                <img alt="" className="absolute left-[-15.64%] max-w-none size-[131.28%] top-[-15.64%]" src={pmdImgImage1} />
                              </div>
                            </div>
                          </div>
                          <div className="[word-break:break-word] flex flex-[1_0_0] flex-col font-['Inter'] font-medium justify-center leading-[0] min-w-px overflow-hidden relative text-[13px] text-[color:black] text-ellipsis tracking-[0px] whitespace-nowrap" data-node-id="I3624:20565;343:19886;314:29920">
                            <p className="leading-[18px] overflow-hidden text-ellipsis">Upto ₹350 off on Google Pay</p>
                          </div>
                        </div>
                        <div className="bg-[white] content-stretch flex gap-[8px] h-[34px] items-center pl-[4px] pr-[12px] py-[4px] relative rounded-[32px] shrink-0" data-node-id="I3624:20565;314:29009" data-name="Offer 2">
                          <div className="content-stretch flex items-center relative shrink-0" data-node-id="I3624:20565;314:29010">
                            <div className="bg-[white] border-[0.5px] border-[rgba(108,132,157,0.18)] border-solid mr-[-12px] relative rounded-[32px] shrink-0 size-[26px]" data-node-id="I3624:20565;314:29011" data-name="Provider Icon">
                              <div className="absolute left-[3.5px] size-[18px] top-[3.5px]" data-node-id="I3624:20565;314:29011;153:13584" data-name="Image">
                                <div className="absolute inset-0 overflow-hidden pointer-events-none">
                                  <img alt="" className="absolute h-full left-0 max-w-none top-0 w-[286.35%]" src={pmdImgImage6} />
                                </div>
                              </div>
                            </div>
                            <div className="bg-[white] border-[0.5px] border-[rgba(108,132,157,0.18)] border-solid mr-[-12px] relative rounded-[32px] shrink-0 size-[26px]" data-node-id="I3624:20565;314:29012" data-name="Provider Icon">
                              <div className="absolute h-[15px] left-[1.5px] top-[5.5px] w-[22px]" data-node-id="I3624:20565;314:29012;133:13489" data-name="Image">
                                <img alt="" className="absolute inset-0 max-w-none object-cover pointer-events-none size-full" src={pmdImgImage7} />
                              </div>
                            </div>
                            <div className="bg-[white] border-[0.5px] border-[rgba(108,132,157,0.18)] border-solid relative rounded-[32px] shrink-0 size-[26px]" data-node-id="I3624:20565;314:29013" data-name="Provider Icon">
                              <div className="-translate-x-1/2 -translate-y-1/2 [word-break:break-word] absolute flex flex-col font-['Inter'] font-semibold h-[9px] justify-center leading-[0] left-[12.5px] not-italic text-[10px] text-[color:#40566d] text-center top-[13px] w-[16px]" data-node-id="I3624:20565;314:29013;14577:41571">
                                <p className="leading-[14px]">+1</p>
                              </div>
                            </div>
                          </div>
                          <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic overflow-hidden relative shrink-0 text-[#2950da] text-[13px] text-ellipsis whitespace-nowrap" data-node-id="I3624:20565;314:29014">
                            <p className="leading-[18px] overflow-hidden text-ellipsis">{`View all `}</p>
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="content-stretch flex flex-col gap-[12px] items-start px-[16px] relative shrink-0 w-full" data-node-id="3624:20566" data-name="RECOMMENDED">
                      <p className="[word-break:break-word] font-['Inter'] font-medium leading-[18px] relative shrink-0 text-[13px] text-[color:#40566d] tracking-[0px] whitespace-nowrap" data-node-id="3624:20567">
                        Recommended
                      </p>
                      <div className="content-stretch flex flex-col items-start relative shrink-0 w-full" data-node-id="3624:20568" data-name="RECOMMENDED">
                        <div className="content-stretch drop-shadow-[0px_0.5px_calc(16px/2)_rgba(25,40,57,0.02)] flex flex-col items-start overflow-clip relative rounded-[12px] shrink-0 w-full" data-node-id="3624:20569">
                          <div className="bg-white border-[rgba(108,132,157,0.18)] border-b border-solid content-stretch flex gap-[12px] items-center overflow-clip p-[12px] relative rounded-tl-[12px] rounded-tr-[12px] shrink-0 w-full" data-node-id="3624:20570" data-name="Mobile Method">
                            <PMD_ProviderIcon className="bg-[white] border border-[rgba(108,132,157,0.18)] border-solid relative rounded-[32px] shrink-0 size-[26px]" type="Google Pay" />
                            <div className="content-stretch flex flex-[1_0_0] gap-[8px] items-start min-w-px relative" data-node-id="3624:20572" data-name="Name/Amount">
                              <div className="content-stretch flex flex-[1_0_0] flex-col gap-[4px] items-start min-w-px relative" data-node-id="3624:20573">
                                <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] relative shrink-0 text-[13px] text-[color:#192839] tracking-[0px] whitespace-nowrap" data-node-id="3624:20574">
                                  <p className="leading-[18px]">Google Pay</p>
                                </div>
                                <div className="content-stretch flex items-center py-[2px] relative rounded-[24px] shrink-0" data-node-id="3624:20575" data-name="Tag">
                                  <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] overflow-hidden relative shrink-0 text-[#006c36] text-[11px] text-ellipsis tracking-[0px] whitespace-nowrap" data-node-id="I3624:20575;7495:55641">
                                    <p className="leading-[14px] overflow-hidden text-ellipsis">15% off on all transactions above ₹499</p>
                                  </div>
                                </div>
                              </div>
                              <div className="content-stretch flex flex-col items-end justify-center relative self-stretch shrink-0" data-node-id="3624:20577" data-name="RHS">
                                <div className="content-stretch flex gap-[4px] items-center justify-end relative shrink-0" data-node-id="3624:20578" data-name="Amount">
                                  <div className="flex items-center justify-center relative shrink-0 size-[16px]">
                                    <div className="-scale-y-100 flex-none rotate-90">
                                      <div className="overflow-clip relative size-[16px]" data-node-id="3624:20580" data-name="arrow-down">
                                        <div className="absolute inset-[34.26%_23.48%_33.33%_23.48%]" data-node-id="I3624:20580;65:837" data-name="Vector">
                                          <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgVector4} />
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                          <div className="bg-white content-stretch flex gap-[12px] items-center overflow-clip p-[12px] relative shrink-0 w-full" data-node-id="3624:20581" data-name="Mobile Method">
                            <PMD_ProviderIcon className="bg-[white] border border-[rgba(108,132,157,0.18)] border-solid relative rounded-[32px] shrink-0 size-[26px]" />
                            <div className="content-stretch flex flex-[1_0_0] gap-[8px] items-start min-w-px relative" data-node-id="3624:20583" data-name="Name/Amount">
                              <div className="content-stretch flex flex-[1_0_0] flex-col gap-[4px] items-start min-w-px relative" data-node-id="3624:20584">
                                <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] relative shrink-0 text-[13px] text-[color:#192839] tracking-[0px] whitespace-nowrap" data-node-id="3624:20585">
                                  <p className="leading-[18px]">HDFC Credit ***5284</p>
                                </div>
                              </div>
                              <div className="content-stretch flex flex-col gap-[8px] items-end justify-center relative self-stretch shrink-0" data-node-id="3624:20587" data-name="RHS">
                                <div className="content-stretch flex gap-[4px] items-center justify-end relative shrink-0" data-node-id="3624:20588" data-name="Amount">
                                  <div className="flex items-center justify-center relative shrink-0 size-[16px]">
                                    <div className="-scale-y-100 flex-none rotate-90">
                                      <div className="overflow-clip relative size-[16px]" data-node-id="3624:20590" data-name="arrow-down">
                                        <div className="absolute inset-[34.26%_23.48%_33.33%_23.48%]" data-node-id="I3624:20590;65:837" data-name="Vector">
                                          <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgVector4} />
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="content-stretch flex flex-col gap-[12px] h-[495px] items-start px-[16px] relative shrink-0 w-full" data-node-id="3624:20593">
                      <p className="[word-break:break-word] font-['Inter'] font-medium leading-[20px] not-italic relative shrink-0 text-[13px] text-[color:#40566d] whitespace-nowrap" data-node-id="3624:20594">
                        More ways to pay
                      </p>
                      <div className="border border-[rgba(108,132,157,0.18)] border-solid h-[448px] overflow-clip relative rounded-[12px] shrink-0 w-[335px]" data-node-id="3624:21012" data-name="Section">
                        <div className="absolute bg-white border-[rgba(108,132,157,0.18)] border-b border-solid content-stretch flex h-[68px] items-center left-[-1px] px-[16px] py-[12px] right-[-1px] top-[-1px]" data-node-id="3624:21013" data-name="Mobile Method">
                          <div className="content-stretch flex flex-[1_0_0] gap-[8px] items-center min-w-px relative" data-node-id="3624:21014" data-name="Name/Amount">
                            <div className="content-stretch flex flex-[1_0_0] gap-[8px] items-center min-w-px relative" data-node-id="3624:21015" data-name="LHS">
                              <PMD_ProvidersIcons className="relative shrink-0 size-[24px]" type="UPI" />
                              <div className="content-stretch flex flex-[1_0_0] flex-col gap-[4px] h-[44px] items-start justify-center min-w-px relative" data-node-id="3624:21017">
                                <div className="content-stretch flex flex-col gap-[4px] h-[22px] items-start justify-center relative shrink-0 w-full" data-node-id="3624:21018" data-name="Middle">
                                  <div className="content-stretch flex gap-[4px] items-center leading-[0] relative shrink-0" data-node-id="3624:21019" data-name="Method name">
                                    <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center not-italic relative shrink-0 text-[14px] text-[color:#192839] whitespace-nowrap" data-node-id="3624:21020">
                                      <p className="leading-[20px]">UPI</p>
                                    </div>
                                    <div className="content-stretch flex items-center relative shrink-0" data-node-id="3624:21021" data-name="Providers">
                                      <div className="grid-cols-[max-content] grid-rows-[max-content] inline-grid mr-[-6.704px] place-items-start relative shrink-0" data-node-id="3624:21022" data-name="Group">
                                        <div className="bg-[white] border-[0.917px] border-[#e3eaf3] border-solid col-start-1 ml-0 mt-0 relative rounded-[16.5px] row-start-1 size-[22px]" data-node-id="3624:21023" data-name="Rectangle" />
                                        <div className="col-start-1 ml-[5.12px] mt-[5.12px] relative row-start-1 size-[12.29px]" data-node-id="3624:21024" data-name="Image">
                                          <div className="absolute inset-0 overflow-hidden pointer-events-none">
                                            <img alt="" className="absolute left-[-15.64%] max-w-none size-[131.28%] top-[-15.64%]" src={pmdImgImage1} />
                                          </div>
                                        </div>
                                      </div>
                                      <div className="grid-cols-[max-content] grid-rows-[max-content] inline-grid mr-[-6.704px] place-items-start relative shrink-0" data-node-id="3624:21025" data-name="Group">
                                        <div className="bg-[white] border-[0.917px] border-[#e3eaf3] border-solid col-start-1 ml-0 mt-0 relative rounded-[16.5px] row-start-1 size-[22px]" data-node-id="3624:21026" data-name="Rectangle" />
                                        <div className="col-start-1 ml-[4.79px] mt-[5.12px] relative row-start-1 size-[12.29px]" data-node-id="3624:21027" data-name="Image">
                                          <div className="absolute inset-0 overflow-hidden pointer-events-none">
                                            <img alt="" className="absolute left-0 max-w-none size-full top-0" src={pmdImgImage8} />
                                          </div>
                                        </div>
                                      </div>
                                      <div className="grid-cols-[max-content] grid-rows-[max-content] inline-grid place-items-start relative shrink-0" data-node-id="3624:21028" data-name="Group">
                                        <div className="bg-[white] border-[0.917px] border-[#e3eaf3] border-solid col-start-1 ml-0 mt-0 relative rounded-[16.5px] row-start-1 size-[22px]" data-node-id="3624:21029" data-name="Rectangle" />
                                        <div className="col-start-1 grid-cols-[max-content] grid-rows-[max-content] inline-grid ml-[4.87px] mt-[4.77px] place-items-start relative row-start-1" data-node-id="3624:21030" data-name="Group">
                                          <div className="col-start-1 ml-0 mt-0 relative row-start-1 size-[12.909px]" data-node-id="3624:21031" data-name="Rectangle" />
                                          <div className="col-start-1 h-[11.761px] ml-[2.3px] mt-[0.57px] relative row-start-1 w-[8.308px]" data-node-id="3624:21032" data-name="Group">
                                            <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgGroup} />
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                                <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#006c36] text-[10px] w-full" data-node-id="3624:21036">
                                  <p className="leading-[18px]">Offer or Subtext</p>
                                </div>
                              </div>
                            </div>
                            <div className="content-stretch flex gap-[6px] items-center justify-end relative shrink-0 w-[100px]" data-node-id="3624:21037">
                              <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[11px] text-[color:rgba(67,75,81,0.32)] whitespace-nowrap" data-node-id="3624:21038">
                                <p className="[text-decoration-skip-ink:none] [text-underline-position:from-font] decoration-from-font decoration-solid leading-[20px] line-through">₹1249</p>
                              </div>
                              <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[13px] text-[color:#192839] w-[39.089px]" data-node-id="3624:21039">
                                <p className="leading-[20px]">₹1249</p>
                              </div>
                              <div className="flex items-center justify-center relative shrink-0 size-[16px]">
                                <div className="-rotate-90 flex-none">
                                  <div className="content-stretch flex gap-[4px] items-center relative" data-node-id="3624:21040" data-name="RHS">
                                    <div className="overflow-clip relative shrink-0 size-[16px]" data-node-id="3624:21042" data-name="arrow-down">
                                      <div className="absolute inset-[34.26%_23.48%_33.33%_23.48%]" data-node-id="I3624:21042;65:837" data-name="Vector">
                                        <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgVector5} />
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                        <div className="absolute border-[#e8ecff] border-b border-solid content-stretch flex flex-col items-start left-[-1px] overflow-clip right-[-1px] top-[67px]" data-node-id="3624:21043" data-name="Frame">
                          <div className="bg-[#f1f5fa] content-stretch flex flex-col gap-[8px] items-start p-[8px] relative shrink-0 w-full" data-node-id="3624:21044">
                            <div className="content-stretch flex gap-[8px] items-start relative shrink-0 w-full" data-node-id="3624:21045">
                              <div className="bg-[white] border-0 border-[rgba(108,132,157,0.18)] border-solid content-stretch flex flex-[1_0_0] gap-[12px] h-[48px] items-center min-w-px overflow-clip px-[16px] py-[8px] relative rounded-[8px]" data-node-id="3624:21046">
                                <div className="bg-white content-stretch flex flex-col items-center justify-center overflow-clip px-px py-[2px] relative shrink-0 size-[20px]" data-node-id="3624:21047" data-name="Logo">
                                  <div className="relative shrink-0 size-[18px]" data-node-id="3624:21048" data-name="Image">
                                    <div className="absolute inset-0 overflow-hidden pointer-events-none">
                                      <img alt="" className="absolute left-0 max-w-none size-full top-0" src={pmdImgImage8} />
                                    </div>
                                  </div>
                                </div>
                                <div className="content-stretch flex flex-[1_0_0] flex-col items-start min-w-px relative" data-node-id="3624:21049" data-name="Body">
                                  <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[14px] text-[color:#192839] w-full" data-node-id="3624:21050">
                                    <p className="leading-[20px]">PhonePe</p>
                                  </div>
                                </div>
                              </div>
                              <div className="bg-[white] border-0 border-[rgba(108,132,157,0.18)] border-solid content-stretch flex flex-[1_0_0] gap-[12px] h-[48px] items-center min-w-px overflow-clip px-[16px] py-[8px] relative rounded-[8px]" data-node-id="3624:21051">
                                <div className="bg-white content-stretch flex flex-col items-center justify-center overflow-clip px-px py-[2px] relative shrink-0 size-[20px]" data-node-id="3624:21052" data-name="Logo">
                                  <div className="h-[15.429px] relative shrink-0 w-full" data-node-id="3624:21053" data-name="Image">
                                    <div className="absolute inset-0 overflow-hidden pointer-events-none">
                                      <img alt="" className="absolute h-[102.27%] left-[-15.75%] max-w-none top-[-1.14%] w-[131.49%]" src={pmdImgImage7} />
                                    </div>
                                  </div>
                                </div>
                                <div className="content-stretch flex flex-[1_0_0] flex-col items-start min-w-px relative" data-node-id="3624:21054" data-name="Body">
                                  <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[14px] text-[color:#192839] whitespace-nowrap" data-node-id="3624:21055">
                                    <p className="leading-[20px]">PayTM</p>
                                  </div>
                                </div>
                              </div>
                            </div>
                            <div className="content-stretch flex gap-[8px] items-start relative shrink-0 w-full" data-node-id="3624:21056">
                              <div className="bg-[white] border-0 border-[rgba(108,132,157,0.18)] border-solid content-stretch flex flex-[1_0_0] gap-[12px] h-[48px] items-center min-w-px overflow-clip px-[16px] py-[8px] relative rounded-[8px]" data-node-id="3624:21057">
                                <div className="bg-white content-stretch flex flex-col items-center justify-center overflow-clip px-px py-[2px] relative shrink-0 size-[20px]" data-node-id="3624:21058" data-name="Logo">
                                  <div className="bg-[#020202] relative rounded-[52px] shrink-0 size-[18px]" data-node-id="3624:21059">
                                    <div className="absolute h-[11px] left-[4px] top-[4px] w-[10px]" data-node-id="3624:21060" data-name="image 24552">
                                      <div className="absolute inset-0 overflow-hidden pointer-events-none">
                                        <img alt="" className="absolute h-[296.3%] left-[-119.49%] max-w-none top-[-74.81%] w-[338.98%]" src={pmdImgImage24552} />
                                      </div>
                                    </div>
                                  </div>
                                </div>
                                <div className="content-stretch flex flex-[1_0_0] flex-col items-start min-w-px relative" data-node-id="3624:21061" data-name="Body">
                                  <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[14px] text-[color:#192839] w-full" data-node-id="3624:21062">
                                    <p className="leading-[20px]">CRED UPI</p>
                                  </div>
                                </div>
                              </div>
                              <div className="bg-[white] border-0 border-[rgba(108,132,157,0.18)] border-solid content-stretch flex flex-[1_0_0] gap-[12px] h-[48px] items-center min-w-px overflow-clip px-[16px] py-[8px] relative rounded-[8px]" data-node-id="3624:21063">
                                <div className="overflow-clip relative shrink-0 size-[20px]" data-node-id="3624:21064" data-name="more">
                                  <div className="absolute inset-[41.67%_12.5%]" data-node-id="I3624:21064;133:13542" data-name="Vector">
                                    <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgVector6} />
                                  </div>
                                </div>
                                <div className="content-stretch flex flex-[1_0_0] flex-col items-start min-w-px relative" data-node-id="3624:21065" data-name="Body">
                                  <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[14px] text-[color:#192839] whitespace-nowrap" data-node-id="3624:21066">
                                    <p className="leading-[20px]">{`Apps & UPI ID`}</p>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                        <div className="absolute contents left-[-1px] right-[-1px] top-[187px]" data-node-id="3624:21067">
                          <div className="absolute bg-white border-0 border-[rgba(108,132,157,0.18)] border-solid h-[68px] left-0 right-0 top-[188px]" data-node-id="3624:21068" data-name="Mobile Method">
                            <div className="absolute content-stretch flex gap-[8px] items-center left-[16px] right-[16px] top-[12px]" data-node-id="3624:21069" data-name="Name/Amount">
                              <div className="content-stretch flex flex-[1_0_0] gap-[8px] items-center min-w-px relative" data-node-id="3624:21070" data-name="LHS">
                                <PMD_ProvidersIcons className="relative shrink-0 size-[24px]" type="Card" />
                                <div className="content-stretch flex flex-[1_0_0] flex-col gap-[4px] h-[44px] items-start justify-center min-w-px relative" data-node-id="3624:21072">
                                  <div className="content-stretch flex flex-col gap-[4px] h-[22px] items-start justify-center relative shrink-0 w-full" data-node-id="3624:21073" data-name="Middle">
                                    <div className="content-stretch flex gap-[4px] items-center leading-[0] relative shrink-0" data-node-id="3624:21074" data-name="Method name">
                                      <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center not-italic relative shrink-0 text-[14px] text-[color:#192839] whitespace-nowrap" data-node-id="3624:21075">
                                        <p className="leading-[20px]">Cards</p>
                                      </div>
                                      <div className="content-stretch flex items-start relative shrink-0" data-node-id="3624:21076" data-name="Providers">
                                        <div className="grid-cols-[max-content] grid-rows-[max-content] inline-grid mr-[-6.704px] place-items-start relative shrink-0" data-node-id="3624:21077" data-name="Group">
                                          <div className="bg-[white] border-[0.917px] border-[#e3eaf3] border-solid col-start-1 ml-0 mt-0 relative rounded-[16.5px] row-start-1 size-[22px]" data-node-id="3624:21078" data-name="Rectangle" />
                                          <div className="col-start-1 h-[6.417px] ml-[2.75px] mt-[8.25px] relative row-start-1 w-[16.5px]" data-node-id="3624:21079" data-name="Image">
                                            <div className="absolute inset-0 overflow-hidden pointer-events-none">
                                              <img alt="" className="absolute h-[210.28%] left-[-22.49%] max-w-none top-[-53.27%] w-[148.7%]" src={pmdImgImage9} />
                                            </div>
                                          </div>
                                        </div>
                                        <div className="grid-cols-[max-content] grid-rows-[max-content] inline-grid mr-[-6.704px] place-items-start relative shrink-0" data-node-id="3624:21080" data-name="Group">
                                          <div className="bg-[white] border-[0.917px] border-[#e3eaf3] border-solid col-start-1 ml-0 mt-0 relative rounded-[16.5px] row-start-1 size-[22px]" data-node-id="3624:21081" data-name="Rectangle" />
                                          <div className="col-start-1 ml-[4.58px] mt-[4.58px] relative row-start-1 size-[12.833px]" data-node-id="3624:21082" data-name="Image">
                                            <img alt="" className="absolute inset-0 max-w-none object-cover pointer-events-none size-full" src={pmdImgImage10} />
                                          </div>
                                        </div>
                                        <div className="grid-cols-[max-content] grid-rows-[max-content] inline-grid place-items-start relative shrink-0" data-node-id="3624:21083" data-name="Group">
                                          <div className="bg-[white] border-[0.917px] border-[#e3eaf3] border-solid col-start-1 ml-0 mt-0 relative rounded-[16.5px] row-start-1 size-[22px]" data-node-id="3624:21084" data-name="Rectangle" />
                                          <div className="col-start-1 h-[4.583px] ml-[2.75px] mt-[9.17px] relative row-start-1 w-[17.417px]" data-node-id="3624:21085" data-name="Image">
                                            <div className="absolute inset-0 overflow-hidden pointer-events-none">
                                              <img alt="" className="absolute h-[136.22%] left-[-10%] max-w-none top-[-18.11%] w-[115%]" src={pmdImgImage11} />
                                            </div>
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                  <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#006c36] text-[10px] w-full" data-node-id="3624:21087">
                                    <p className="leading-[18px]">Offer or Subtext</p>
                                  </div>
                                </div>
                              </div>
                              <div className="content-stretch flex gap-[6px] items-center justify-end relative shrink-0 w-[100px]" data-node-id="3624:21088">
                                <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[11px] text-[color:rgba(67,75,81,0.32)] whitespace-nowrap" data-node-id="3624:21089">
                                  <p className="[text-decoration-skip-ink:none] [text-underline-position:from-font] decoration-from-font decoration-solid leading-[20px] line-through">₹1549</p>
                                </div>
                                <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[13px] text-[color:#192839] w-[39.089px]" data-node-id="3624:21090">
                                  <p className="leading-[20px]">₹1249</p>
                                </div>
                                <div className="flex items-center justify-center relative shrink-0 size-[16px]">
                                  <div className="-rotate-90 flex-none">
                                    <div className="content-stretch flex gap-[4px] items-center relative" data-node-id="3624:21091" data-name="RHS">
                                      <div className="overflow-clip relative shrink-0 size-[16px]" data-node-id="3624:21093" data-name="arrow-down">
                                        <div className="absolute inset-[34.26%_23.48%_33.33%_23.48%]" data-node-id="I3624:21093;65:837" data-name="Vector">
                                          <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgVector5} />
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                        <div className="absolute bg-white border-[rgba(108,132,157,0.18)] border-b border-solid border-t content-stretch flex h-[64px] items-center left-[-1px] min-h-[64px] px-[16px] py-[12px] right-[-1px] top-[255px]" data-node-id="3624:21096" data-name="Mobile Method">
                          <div className="content-stretch flex flex-[1_0_0] gap-[8px] items-start min-w-px relative" data-node-id="3624:21097" data-name="Name/Amount">
                            <div className="content-stretch flex flex-[1_0_0] gap-[8px] items-center min-w-px relative" data-node-id="3624:21098" data-name="LHS">
                              <PMD_ProvidersIcons className="relative shrink-0 size-[24px]" type="Netbanking" />
                              <div className="flex flex-[1_0_0] flex-row items-center self-stretch">
                                <div className="content-stretch flex flex-[1_0_0] flex-col gap-[2px] h-full items-start justify-center leading-[0] min-w-px relative" data-node-id="3624:21100" data-name="Middle">
                                  <div className="content-stretch flex gap-[4px] items-center relative shrink-0" data-node-id="3624:21101" data-name="Method name">
                                    <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center not-italic relative shrink-0 text-[14px] text-[color:#192839] whitespace-nowrap" data-node-id="3624:21102">
                                      <p className="leading-[20px]">Netbanking</p>
                                    </div>
                                    <div className="content-stretch flex items-center relative shrink-0" data-node-id="3624:21103" data-name="Providers">
                                      <div className="grid-cols-[max-content] grid-rows-[max-content] inline-grid mr-[-6.704px] place-items-start relative shrink-0" data-node-id="3624:21104" data-name="Group">
                                        <div className="bg-[white] border-[0.917px] border-[#e3eaf3] border-solid col-start-1 ml-0 mt-0 relative rounded-[16.5px] row-start-1 size-[22px]" data-node-id="3624:21105" data-name="Rectangle" />
                                        <div className="col-start-1 ml-[5.12px] mt-[5.12px] relative row-start-1 size-[12.29px]" data-node-id="3624:21106" data-name="Image">
                                          <div className="absolute inset-0 overflow-hidden pointer-events-none">
                                            <img alt="" className="absolute left-[-15.64%] max-w-none size-[131.28%] top-[-15.64%]" src={pmdImgImage1} />
                                          </div>
                                        </div>
                                      </div>
                                      <div className="grid-cols-[max-content] grid-rows-[max-content] inline-grid mr-[-6.704px] place-items-start relative shrink-0" data-node-id="3624:21107" data-name="Group">
                                        <div className="bg-[white] border-[0.917px] border-[#e3eaf3] border-solid col-start-1 ml-0 mt-0 relative rounded-[16.5px] row-start-1 size-[22px]" data-node-id="3624:21108" data-name="Rectangle" />
                                        <div className="col-start-1 ml-[4.79px] mt-[5.12px] relative row-start-1 size-[12.29px]" data-node-id="3624:21109" data-name="Image">
                                          <div className="absolute inset-0 overflow-hidden pointer-events-none">
                                            <img alt="" className="absolute left-0 max-w-none size-full top-0" src={pmdImgImage8} />
                                          </div>
                                        </div>
                                      </div>
                                      <div className="grid-cols-[max-content] grid-rows-[max-content] inline-grid place-items-start relative shrink-0" data-node-id="3624:21110" data-name="Group">
                                        <div className="bg-[white] border-[0.917px] border-[#e3eaf3] border-solid col-start-1 ml-0 mt-0 relative rounded-[16.5px] row-start-1 size-[22px]" data-node-id="3624:21111" data-name="Rectangle" />
                                        <div className="col-start-1 grid-cols-[max-content] grid-rows-[max-content] inline-grid ml-[4.87px] mt-[4.77px] place-items-start relative row-start-1" data-node-id="3624:21112" data-name="Group">
                                          <div className="col-start-1 ml-0 mt-0 relative row-start-1 size-[12.909px]" data-node-id="3624:21113" data-name="Rectangle" />
                                          <div className="col-start-1 h-[11.762px] ml-[2.3px] mt-[0.57px] relative row-start-1 w-[8.308px]" data-node-id="3624:21114" data-name="Group">
                                            <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgGroup1} />
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                  <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center min-w-full not-italic relative shrink-0 text-[#006c36] text-[10px] w-[min-content]" data-node-id="3624:21117">
                                    <p className="leading-[18px]">Offer or Subtext</p>
                                  </div>
                                </div>
                              </div>
                            </div>
                            <div className="content-stretch flex flex-col items-end justify-center relative self-stretch shrink-0" data-node-id="3624:21118" data-name="RHS">
                              <div className="content-stretch flex gap-[6px] items-center justify-end relative shrink-0 w-[100px]" data-node-id="3624:21119">
                                <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[11px] text-[color:rgba(67,75,81,0.32)] whitespace-nowrap" data-node-id="3624:21120">
                                  <p className="[text-decoration-skip-ink:none] [text-underline-position:from-font] decoration-from-font decoration-solid leading-[20px] line-through">₹1249</p>
                                </div>
                                <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[13px] text-[color:#192839] w-[39.089px]" data-node-id="3624:21121">
                                  <p className="leading-[20px]">₹1249</p>
                                </div>
                                <div className="flex items-center justify-center relative shrink-0 size-[16px]">
                                  <div className="-rotate-90 flex-none">
                                    <div className="content-stretch flex gap-[4px] items-center relative" data-node-id="3624:21122" data-name="RHS">
                                      <div className="overflow-clip relative shrink-0 size-[16px]" data-node-id="3624:21124" data-name="arrow-down">
                                        <div className="absolute inset-[34.26%_23.48%_33.33%_23.48%]" data-node-id="I3624:21124;65:837" data-name="Vector">
                                          <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgVector5} />
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                        <div className="absolute bg-white border-[rgba(108,132,157,0.18)] border-b border-solid h-[64px] left-[-1px] right-[-1px] top-[319px]" data-node-id="3624:21125" data-name="Mobile Method">
                          <div className="absolute content-stretch flex gap-[8px] items-center left-[16px] right-[16px] top-[11px]" data-node-id="3624:21126" data-name="Name/Amount">
                            <div className="content-stretch flex flex-[1_0_0] gap-[8px] items-center min-w-px relative" data-node-id="3624:21127" data-name="LHS">
                              <PMD_ProvidersIcons className="relative shrink-0 size-[24px]" type="EMI" />
                              <div className="flex flex-[1_0_0] flex-row items-center self-stretch">
                                <div className="content-stretch flex flex-[1_0_0] flex-col gap-[2px] h-full items-start justify-center leading-[0] min-w-px relative" data-node-id="3624:21129" data-name="Middle">
                                  <div className="content-stretch flex gap-[4px] items-center relative shrink-0" data-node-id="3624:21130" data-name="Method name">
                                    <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center not-italic relative shrink-0 text-[14px] text-[color:#192839] whitespace-nowrap" data-node-id="3624:21131">
                                      <p className="leading-[20px]">EMI</p>
                                    </div>
                                    <div className="content-stretch flex items-start relative shrink-0" data-node-id="3624:21132" data-name="Providers">
                                      <div className="grid-cols-[max-content] grid-rows-[max-content] inline-grid mr-[-6.704px] place-items-start relative shrink-0" data-node-id="3624:21133" data-name="Group">
                                        <div className="bg-[white] border-[0.917px] border-[#e3eaf3] border-solid col-start-1 ml-0 mt-0 relative rounded-[16.5px] row-start-1 size-[22px]" data-node-id="3624:21134" data-name="Rectangle" />
                                        <div className="col-start-1 ml-[6.14px] mt-[5.65px] relative row-start-1 size-[10.242px]" data-node-id="3624:21135" data-name="image 24550">
                                          <img alt="" className="absolute inset-0 max-w-none object-cover pointer-events-none size-full" src={pmdImgImage24550} />
                                        </div>
                                      </div>
                                      <div className="grid-cols-[max-content] grid-rows-[max-content] inline-grid mr-[-6.704px] place-items-start relative shrink-0" data-node-id="3624:21136" data-name="Group">
                                        <div className="bg-[white] border-[0.917px] border-[#e3eaf3] border-solid col-start-1 ml-0 mt-0 relative rounded-[16.5px] row-start-1 size-[22px]" data-node-id="3624:21137" data-name="Rectangle" />
                                        <div className="col-start-1 h-[7.489px] ml-[4.63px] mt-[7.38px] relative row-start-1 w-[13.314px]" data-node-id="3624:21138" data-name="image 24551">
                                          <img alt="" className="absolute inset-0 max-w-none object-cover pointer-events-none size-full" src={pmdImgImage24551} />
                                        </div>
                                      </div>
                                      <div className="grid-cols-[max-content] grid-rows-[max-content] inline-grid place-items-start relative shrink-0" data-node-id="3624:21139" data-name="Group">
                                        <div className="bg-[white] border-[0.917px] border-[#e3eaf3] border-solid col-start-1 ml-0 mt-0 relative rounded-[16.5px] row-start-1 size-[22px]" data-node-id="3624:21140" data-name="Rectangle" />
                                        <div className="col-start-1 ml-[5.49px] mt-[6.14px] relative row-start-1 size-[10.242px]" data-node-id="3624:21141" data-name="Image">
                                          <img alt="" className="absolute inset-0 max-w-none object-cover pointer-events-none size-full" src={pmdImgImage12} />
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                  <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center min-w-full not-italic relative shrink-0 text-[#006c36] text-[10px] w-[min-content]" data-node-id="3624:21142">
                                    <p className="leading-[18px]">Offer or Subtext</p>
                                  </div>
                                </div>
                              </div>
                            </div>
                            <div className="flex flex-row items-center self-stretch">
                              <div className="content-stretch flex flex-col h-full items-end justify-center relative shrink-0" data-node-id="3624:21143" data-name="RHS">
                                <div className="content-stretch flex gap-[6px] items-center justify-end relative shrink-0 w-[100px]" data-node-id="3624:21144">
                                  <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[11px] text-[color:rgba(67,75,81,0.32)] whitespace-nowrap" data-node-id="3624:21145">
                                    <p className="[text-decoration-skip-ink:none] [text-underline-position:from-font] decoration-from-font decoration-solid leading-[20px] line-through">₹1249</p>
                                  </div>
                                  <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[13px] text-[color:#192839] w-[39.089px]" data-node-id="3624:21146">
                                    <p className="leading-[20px]">₹1249</p>
                                  </div>
                                  <div className="flex items-center justify-center relative shrink-0 size-[16px]">
                                    <div className="-rotate-90 flex-none">
                                      <div className="content-stretch flex gap-[4px] items-center relative" data-node-id="3624:21147" data-name="RHS">
                                        <div className="overflow-clip relative shrink-0 size-[16px]" data-node-id="3624:21149" data-name="arrow-down">
                                          <div className="absolute inset-[34.26%_23.48%_33.33%_23.48%]" data-node-id="I3624:21149;65:837" data-name="Vector">
                                            <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgVector5} />
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                        <div className="absolute bg-white border-[rgba(108,132,157,0.18)] border-b border-solid content-stretch flex h-[64px] items-center left-[-1px] min-h-[64px] px-[16px] py-[12px] right-[-1px] top-[383px]" data-node-id="3624:21153" data-name="Mobile Method">
                          <div className="content-stretch flex flex-[1_0_0] gap-[8px] items-start min-w-px relative" data-node-id="3624:21154" data-name="Name/Amount">
                            <div className="content-stretch flex flex-[1_0_0] gap-[8px] items-center min-w-px relative" data-node-id="3624:21155" data-name="LHS">
                              <PMD_ProvidersIcons className="relative shrink-0 size-[24px]" />
                              <div className="flex flex-[1_0_0] flex-row items-center self-stretch">
                                <div className="content-stretch flex flex-[1_0_0] flex-col gap-[2px] h-full items-start justify-center min-w-px relative" data-node-id="3624:21157" data-name="Middle">
                                  <div className="content-stretch flex gap-[4px] items-center relative shrink-0" data-node-id="3624:21158" data-name="Method name">
                                    <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[14px] text-[color:#192839] whitespace-nowrap" data-node-id="3624:21159">
                                      <p className="leading-[20px]">Cash on Delivery</p>
                                    </div>
                                  </div>
                                  <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] overflow-hidden relative shrink-0 text-[color:#d92d20] text-[length:10px] text-ellipsis tracking-[0px] whitespace-nowrap" data-node-id="3624:21161">
                                    <p className="leading-[14px] overflow-hidden text-[10px] text-ellipsis">+₹150 Extra</p>
                                  </div>
                                </div>
                              </div>
                            </div>
                            <div className="content-stretch flex flex-col items-end justify-center relative self-stretch shrink-0" data-node-id="3624:21162" data-name="RHS">
                              <div className="content-stretch flex gap-[6px] items-center justify-end relative shrink-0 w-[100px]" data-node-id="3624:21163">
                                <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[11px] text-[color:rgba(67,75,81,0.32)] whitespace-nowrap" data-node-id="3624:21164">
                                  <p className="[text-decoration-skip-ink:none] [text-underline-position:from-font] decoration-from-font decoration-solid leading-[20px] line-through">₹1249</p>
                                </div>
                                <div className="[word-break:break-word] flex flex-col font-['Inter'] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[13px] text-[color:#192839] w-[39.089px]" data-node-id="3624:21165">
                                  <p className="leading-[20px]">₹1249</p>
                                </div>
                                <div className="flex items-center justify-center relative shrink-0 size-[16px]">
                                  <div className="-rotate-90 flex-none">
                                    <div className="content-stretch flex gap-[4px] items-center relative" data-node-id="3624:21166" data-name="RHS">
                                      <div className="overflow-clip relative shrink-0 size-[16px]" data-node-id="3624:21168" data-name="arrow-down">
                                        <div className="absolute inset-[34.26%_23.48%_33.33%_23.48%]" data-node-id="I3624:21168;65:837" data-name="Vector">
                                          <img alt="" className="absolute block inset-0 max-w-none size-full" src={pmdImgVector5} />
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── ControlPanel.tsx ────────────────────────────────────────────────────

type Mode = 'default' | 'customize';

type ControlPanelProps = {
  mode: Mode;
  onModeChange: (m: Mode) => void;
  config: CardConfig;
  onChange: (next: CardConfig) => void;
};

const GREEN_BLACK: HighlightColor[] = ['green', 'black'];

function ControlPanel({ mode, onModeChange, config, onChange }: ControlPanelProps) {
  const selectedCards = CARD_IDS.filter((id) => config.badges[id] != null);
  const slotsLeft = MAX_BADGES - selectedCards.length;
  const globalBadge = getGlobalBadgeColor(config); // null when only red or no badges
  const redCard = getRedCardId(config);
  const hasAnyBadge = selectedCards.length > 0;

  // ─── Step 1 ─── toggle a card slot
  const toggleCard = (id: CardId, checked: boolean) => {
    const next: CardConfig = { ...config, badges: { ...config.badges } };
    if (checked) {
      if (selectedCards.length >= MAX_BADGES) return;
      // New cards adopt the current global color (defaults to green if there's none yet).
      const color = globalBadge ?? 'green';
      next.badges[id] = { color, text: 'Pay online to get 10% off' };
    } else {
      delete next.badges[id];
      // If the removed card was the red one, no special handling needed —
      // getRedCardId will return null on next render.
    }
    onChange(next);
  };

  const clearBadges = () => onChange({ ...config, badges: {} });

  // ─── Step 2 ─── flip the global colour for every non-red badge
  const flipGlobalBadge = (color: HighlightColor) => {
    onChange(setGlobalBadgeColor(config, color));
  };

  // ─── Step 2 ─── per-card "make red" toggle
  const toggleRed = (id: CardId, makeRed: boolean) => {
    onChange(setRedCard(config, makeRed ? id : null));
  };

  // ─── Step 2 ─── per-card badge text
  const setBadgeText = (id: CardId, text: string) => {
    const cur = config.badges[id];
    if (!cur) return;
    onChange({ ...config, badges: { ...config.badges, [id]: { ...cur, text } } });
  };

  // ─── Step 3 ─── pick which card (if any) gets highlighted
  const setHighlightCard = (cardId: CardId | 'none') => {
    if (cardId === 'none') {
      onChange({ ...config, highlight: null });
      return;
    }
    // Per-card rule: only the highlighted card's OWN badge constrains the color.
    const badge = config.badges[cardId];
    let color: HighlightColor;
    if (!badge || badge.color === 'red') {
      // No conflict — keep previous color if any, else default to green.
      color = config.highlight?.color ?? 'green';
    } else {
      // Badge is green or black on this card — highlight must be the other.
      color = badge.color === 'green' ? 'black' : 'green';
    }
    onChange({ ...config, highlight: { cardId, color } });
  };

  // ─── Step 3 ─── pick the highlight colour
  const setHighlightColor = (color: HighlightColor) => {
    if (!config.highlight) return;
    // Per-card: only block if this card's badge has the same color.
    const badge = config.badges[config.highlight.cardId];
    if (badge && badge.color === color) return;
    onChange({ ...config, highlight: { ...config.highlight, color } });
  };

  const reset = () => onChange({ badges: {}, highlight: null, priceMode: 'full', badgeLayout: 'centered' });

  // The highlight color that's forbidden — depends ONLY on the highlighted
  // card's own badge (per-card rule). null if no card highlighted or its
  // badge doesn't constrain (no badge / red badge).
  const forbiddenHighlight: HighlightColor | null = (() => {
    if (!config.highlight) return null;
    const badge = config.badges[config.highlight.cardId];
    if (!badge || badge.color === 'red') return null;
    return badge.color as HighlightColor;
  })();

  return (
    <div className="bg-white rounded-xl shadow-lg p-5 font-['Inter'] text-[13px] text-[#192839]">
      {/* Mode toggle — always at the top */}
      <div className="flex bg-[#f5f7fa] rounded-full p-0.5 mb-4 w-full">
        <ModeButton active={mode === 'default'} onClick={() => onModeChange('default')}>
          Default
        </ModeButton>
        <ModeButton active={mode === 'customize'} onClick={() => onModeChange('customize')}>
          Customize
        </ModeButton>
      </div>

      {mode === 'default' && (
        <p className="text-[12px] text-[#6c849d] leading-[1.5]">
          Click <b>Customize</b> above to add badges, change badge colours, and apply a coloured
          highlight to one card.
        </p>
      )}

      {mode === 'customize' && (
        <>
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-[15px] font-semibold">Card config</h2>
        <button
          type="button"
          onClick={reset}
          className="text-[11px] text-[#6c849d] hover:text-[#192839] underline"
        >
          reset all
        </button>
      </div>

      {/* ─── Step 1 ─── */}
      <Step n={1} title="Pick cards with badges" hint={`Max ${MAX_BADGES} • ${slotsLeft} left`}>
        <div className="space-y-2">
          {CARD_IDS.map((id) => {
            const checked = config.badges[id] != null;
            const disabled = !checked && slotsLeft <= 0;
            return (
              <label
                key={id}
                className={`flex items-center gap-2 ${disabled ? 'opacity-40' : 'cursor-pointer'}`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled}
                  onChange={(e) => toggleCard(id, e.target.checked)}
                />
                <span>{CARD_LABELS[id]}</span>
              </label>
            );
          })}
        </div>
        {hasAnyBadge && (
          <button
            type="button"
            onClick={clearBadges}
            className="mt-3 text-[11px] text-[#6c849d] hover:text-[#192839] underline"
          >
            clear all badges (none)
          </button>
        )}
      </Step>

      {/* ─── Step 2 ─── */}
      <Step n={2} title="Badge color" hint="Flip global • make any one red">
        {!hasAnyBadge ? (
          <p className="text-[11px] text-[#6c849d] italic">No badges. Pick at least one card in step 1.</p>
        ) : (
          <>
            <Radio
              label="Global"
              value={globalBadge ?? 'green'}
              options={GREEN_BLACK}
              onChange={flipGlobalBadge}
              hint={!globalBadge ? 'No non-red badges yet — pick green or black to apply.' : undefined}
            />
            <div className="mt-4">
              <p className="text-[11px] font-medium uppercase tracking-wider text-[#6c849d] mb-2">
                Make one card red instead{' '}
                <span className="font-normal normal-case tracking-normal">(max 1)</span>
              </p>
              <div className="space-y-2">
                {selectedCards.map((id) => {
                  const isRed = redCard === id;
                  const disabled = redCard != null && !isRed; // another card already red
                  return (
                    <div key={id}>
                      <label
                        className={`flex items-center gap-2 ${disabled ? 'opacity-40' : 'cursor-pointer'}`}
                      >
                        <input
                          type="checkbox"
                          checked={isRed}
                          disabled={disabled}
                          onChange={(e) => toggleRed(id, e.target.checked)}
                        />
                        <span>
                          {CARD_LABELS[id]}
                          <span className="ml-2 inline-block w-2 h-2 rounded-full align-middle" style={{ backgroundColor: isRed ? '#c91d1d' : (globalBadge === 'black' ? '#1c1c1c' : '#008743') }} />
                        </span>
                      </label>
                      <input
                        type="text"
                        className="mt-1 ml-6 w-[calc(100%-1.5rem)] border border-[#e3eaf3] rounded px-2 py-1 text-[11px]"
                        value={config.badges[id]?.text ?? ''}
                        onChange={(e) => setBadgeText(id, e.target.value)}
                        placeholder="Badge text"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </Step>

      {/* ─── Step 3 ─── */}
      <Step n={3} title="Color one card">
        <div className="space-y-2">
          <Row label="Card">
            <select
              className="border border-[#e3eaf3] rounded px-2 py-1 text-[12px]"
              value={config.highlight?.cardId ?? 'none'}
              onChange={(e) => setHighlightCard(e.target.value as CardId | 'none')}
            >
              <option value="none">none</option>
              {CARD_IDS.map((id) => (
                <option key={id} value={id}>
                  {CARD_LABELS[id]}
                </option>
              ))}
            </select>
          </Row>
          {config.highlight && (
            <>
              <Radio
                label="Color"
                value={config.highlight.color}
                options={GREEN_BLACK}
                onChange={setHighlightColor}
                disabledOption={forbiddenHighlight ?? undefined}
              />
              {forbiddenHighlight && (
                <p className="text-[11px] text-[#6c849d] mt-1 leading-[1.4] bg-[#f5f7fa] border border-[#e3eaf3] rounded px-2 py-1.5">
                  ℹ️ This card's badge is <b>{forbiddenHighlight}</b>, so its color can only be{' '}
                  <b>{forbiddenHighlight === 'green' ? 'black' : 'green'}</b>.
                </p>
              )}
            </>
          )}
          {!config.highlight && (
            <p className="text-[11px] text-[#6c849d] italic">No card highlighted.</p>
          )}
        </div>
      </Step>

      {/* ─── Step 4 ─── Price visibility */}
      <Step n={4} title="Price visibility" hint="Show or hide the prices on each card">
        <div className="space-y-1.5">
          {(['full', 'no-strike', 'none'] as const).map((mode) => (
            <label key={mode} className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="priceMode"
                checked={(config.priceMode ?? 'full') === mode}
                onChange={() => onChange({ ...config, priceMode: mode })}
              />
              <span>
                {mode === 'full' && 'Show both prices'}
                {mode === 'no-strike' && 'Hide strikethrough price only'}
                {mode === 'none' && 'Hide both prices'}
              </span>
            </label>
          ))}
        </div>
      </Step>

      {/* ─── Step 5 ─── Badge layout */}
      <Step n={5} title="Badge layout" hint="Where badges sit on each card" last>
        <div className="space-y-1.5">
          {(['centered', 'above-price'] as const).map((layout) => (
            <label key={layout} className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="badgeLayout"
                checked={(config.badgeLayout ?? 'centered') === layout}
                onChange={() => onChange({ ...config, badgeLayout: layout })}
              />
              <span>
                {layout === 'centered' && 'Ribbon centered above card'}
                {layout === 'above-price' && 'Pill above the price'}
              </span>
            </label>
          ))}
        </div>
      </Step>
        </>
      )}
    </div>
  );
}

function ModeButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        'flex-1 px-3 py-1.5 rounded-full text-[12px] font-medium transition-colors',
        active ? 'bg-[#192839] text-white' : 'text-[#6c849d] hover:text-[#192839]',
      ].join(' ')}
    >
      {children}
    </button>
  );
}

// ─── small UI atoms ──────────────────────────────────────────────────────

function Step({
  n,
  title,
  hint,
  children,
  last,
}: {
  n: number;
  title: string;
  hint?: string;
  children: React.ReactNode;
  last?: boolean;
}) {
  return (
    <section className={last ? '' : 'mb-5 pb-5 border-b border-[#eef1f6]'}>
      <h3 className="text-[12px] font-semibold uppercase tracking-wider text-[#6c849d] mb-2 flex items-center gap-2">
        <span className="inline-flex items-center justify-center w-[18px] h-[18px] rounded-full bg-[#192839] text-white text-[10px]">
          {n}
        </span>
        {title}
      </h3>
      {hint && <p className="text-[11px] text-[#6c849d] mb-3 ml-[26px]">{hint}</p>}
      <div className="ml-[26px]">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <label className="font-medium">{label}</label>
      {children}
    </div>
  );
}

function Radio<T extends string>({
  label,
  value,
  options,
  onChange,
  disabledOption,
  hint,
}: {
  label: string;
  value: T;
  options: readonly T[];
  onChange: (v: T) => void;
  disabledOption?: T;
  hint?: string;
}) {
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <label className="font-medium">{label}</label>
        <div className="flex gap-1 bg-[#f5f7fa] rounded-md p-0.5 border border-[#e3eaf3]">
          {options.map((opt) => {
            const disabled = opt === disabledOption;
            const active = value === opt;
            return (
              <button
                key={opt}
                type="button"
                disabled={disabled}
                onClick={() => onChange(opt)}
                className={[
                  'px-2.5 py-1 text-[11px] rounded transition-colors capitalize',
                  active ? 'bg-white shadow-sm font-medium' : '',
                  disabled ? 'opacity-30 cursor-not-allowed' : 'hover:bg-white/60',
                ].join(' ')}
              >
                {opt}
              </button>
            );
          })}
        </div>
      </div>
      {hint && <p className="text-[11px] text-[#6c849d] mt-1">{hint}</p>}
    </div>
  );
}

// ─── App (default export) ────────────────────────────────────────────────
// Renders the phone preview + ControlPanel side-by-side with a Default/
// Customize mode toggle inside the panel.
function MagicRewirePrototype() {
  const [mode, setMode] = useState<Mode>('default');
  const [config, setConfig] = useState<CardConfig>(defaultConfig);

  return (
    <div className="min-h-screen w-full bg-[#e9ecf1] py-8">
      <div className="flex justify-center">
        <div
          className="relative shadow-2xl rounded-[12px] overflow-hidden bg-white"
          style={{ width: 375, height: 766 }}
        >
          {mode === 'default' ? <PaymentMethodsDefault /> : <PaymentMethods config={config} />}
        </div>
      </div>

      <aside className="fixed right-6 top-8 w-[320px] max-h-[calc(100vh-4rem)] overflow-y-auto">
        <ControlPanel
          mode={mode}
          onModeChange={setMode}
          config={config}
          onChange={setConfig}
        />
      </aside>
    </div>
  );
}

export default MagicRewirePrototype;
