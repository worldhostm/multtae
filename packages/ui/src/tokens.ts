// generated from design/tokens.json
export const tokens = {
  "color": {
    "brand": {
      "primary": "#0B5FFF",
      "primary-pressed": "#0847BF",
      "on-primary": "#FFFFFF"
    },
    "neutral": {
      "0": "#FFFFFF",
      "50": "#F7F8FA",
      "100": "#EEF0F3",
      "200": "#DFE3E8",
      "400": "#9AA3AF",
      "600": "#5B6572",
      "900": "#111318"
    },
    "status": {
      "available": "#1B8A4C",
      "available-bg": "#E6F5EC",
      "few-left": "#D97706",
      "few-left-bg": "#FEF3C7",
      "closing": "#DC2626",
      "closing-bg": "#FEE2E2",
      "closed": "#6B7280",
      "closed-bg": "#F3F4F6",
      "suspended": "#374151",
      "suspended-pattern": "diagonal-stripe",
      "weather-cancel": "#B91C1C",
      "departure-ok": "#047857"
    }
  },
  "font": {
    "family": "Pretendard Variable",
    "size": {
      "xs": 12,
      "sm": 14,
      "md": 16,
      "lg": 18,
      "xl": 22,
      "2xl": 28
    },
    "owner-base": 18,
    "owner-scale": {
      "normal": 1,
      "large": 1.15,
      "xlarge": 1.3
    }
  },
  "space": {
    "1": 4,
    "2": 8,
    "3": 12,
    "4": 16,
    "5": 20,
    "6": 24,
    "8": 32
  },
  "radius": {
    "sm": 8,
    "md": 12,
    "lg": 16,
    "full": 999
  },
  "shadow": {
    "card": "0 1px 2px rgba(0,0,0,.06), 0 4px 12px rgba(0,0,0,.06)"
  },
  "size": {
    "cta-height": 56,
    "tabbar-height": 64,
    "touch-min": 48
  },
  "breakpoint": {
    "mobile": 360,
    "tablet": 768,
    "desktop": 1280
  }
} as const;
export type Tokens = typeof tokens;
