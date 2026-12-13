import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["selector", '[data-theme="dark"]'],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    /* Class strings also live in shared data/config modules (e.g. the
       department icon palette). Without these globs Tailwind never emits
       those utilities, so their dark-mode variants silently disappear. */
    "./src/lib/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/data/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: "rgb(var(--primary-rgb) / <alpha-value>)",
          dark: "rgb(var(--primary-dark-rgb) / <alpha-value>)",
          light: "rgb(var(--primary-light-rgb) / <alpha-value>)",
          hover: "rgb(var(--primary-hover-rgb) / <alpha-value>)",
          foreground: "rgb(var(--primary-foreground-rgb) / <alpha-value>)",
          50: "rgb(var(--primary-50-rgb) / <alpha-value>)",
          100: "rgb(var(--primary-100-rgb) / <alpha-value>)",
          200: "rgb(var(--primary-200-rgb) / <alpha-value>)",
        },
        navy: {
          DEFAULT: "rgb(var(--navy-rgb) / <alpha-value>)",
          900: "rgb(var(--navy-rgb) / <alpha-value>)",
          800: "#1E293B",
        },
        ink: {
          primary: "rgb(var(--text-primary-rgb) / <alpha-value>)",
          secondary: "rgb(var(--text-secondary-rgb) / <alpha-value>)",
          muted: "rgb(var(--text-muted-rgb) / <alpha-value>)",
        },
        surface: {
          DEFAULT: "rgb(var(--surface-rgb) / <alpha-value>)",
          subtle: "rgb(var(--surface-subtle-rgb) / <alpha-value>)",
          elevated: "rgb(var(--surface-elevated-rgb) / <alpha-value>)",
          muted: "rgb(var(--surface-muted-rgb) / <alpha-value>)",
          hover: "rgb(var(--surface-hover-rgb) / <alpha-value>)",
          active: "rgb(var(--surface-active-rgb) / <alpha-value>)",
          cyan: "rgb(var(--surface-cyan-rgb) / <alpha-value>)",
          cyanDeep: "rgb(var(--surface-cyan-deep-rgb) / <alpha-value>)",
          cyanDark: "rgb(var(--surface-cyan-dark-rgb) / <alpha-value>)",
        },
        line: {
          DEFAULT: "rgb(var(--border-rgb) / <alpha-value>)",
          soft: "rgb(var(--border-soft-rgb) / <alpha-value>)",
        },
        success: "rgb(var(--success-rgb) / <alpha-value>)",
        warning: "rgb(var(--warning-rgb) / <alpha-value>)",
        danger: "rgb(var(--danger-rgb) / <alpha-value>)",
        info: "rgb(var(--info-rgb) / <alpha-value>)",

        /* Semantic theme tokens — reference CSS variables for dark mode support. */
        background: "rgb(var(--background-rgb) / <alpha-value>)",
        "surface-elevated": "rgb(var(--surface-elevated-rgb) / <alpha-value>)",
        "surface-muted": "rgb(var(--surface-muted-rgb) / <alpha-value>)",
        "surface-hover": "rgb(var(--surface-hover-rgb) / <alpha-value>)",
        "surface-active": "rgb(var(--surface-active-rgb) / <alpha-value>)",

        foreground: "rgb(var(--text-primary-rgb) / <alpha-value>)",
        "foreground-secondary": "rgb(var(--text-secondary-rgb) / <alpha-value>)",
        "foreground-muted": "rgb(var(--text-muted-rgb) / <alpha-value>)",

        border: "rgb(var(--border-rgb) / <alpha-value>)",
        "border-strong": "rgb(var(--border-strong-rgb) / <alpha-value>)",

        sidebar: {
          DEFAULT: "var(--sidebar-bg)",
        },
        topbar: {
          DEFAULT: "var(--topbar-bg)",
        },

        input: {
          background: "rgb(var(--input-background-rgb) / <alpha-value>)",
          border: "rgb(var(--input-border-rgb) / <alpha-value>)",
          placeholder: "rgb(var(--input-placeholder-rgb) / <alpha-value>)",
        },

        focus: {
          ring: "rgb(var(--focus-ring-rgb) / <alpha-value>)",
        },
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
      },
      maxWidth: {
        container: "1200px",
        prose: "65ch",
      },
      borderRadius: {
        xs: "6px",
        sm: "10px",
        DEFAULT: "12px",
        md: "14px",
        lg: "18px",
        xl: "24px",
        "2xl": "32px",
        "3xl": "40px",
      },
      boxShadow: {
        soft: "var(--shadow-soft)",
        card: "var(--shadow-card)",
        cardHover: "var(--shadow-card-hover)",
        pop: "var(--shadow-pop)",
        insetCyan: "var(--shadow-inset-cyan)",
        tealGlow: "var(--shadow-teal-glow)",
        theme: "var(--shadow)",
      },
      keyframes: {
        floatY: {
          "0%, 100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-10px)" },
        },
        floatYSlow: {
          "0%, 100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-6px)" },
        },
        pulseRing: {
          "0%": { transform: "scale(0.95)", opacity: "0.7" },
          "70%": { transform: "scale(1.4)", opacity: "0" },
          "100%": { transform: "scale(1.4)", opacity: "0" },
        },
        fadeUp: {
          "0%": { transform: "translateY(12px)", opacity: "0" },
          "100%": { transform: "translateY(0)", opacity: "1" },
        },
        blobDrift: {
          "0%, 100%": { transform: "translate(0,0) scale(1)" },
          "33%": { transform: "translate(20px,-15px) scale(1.04)" },
          "66%": { transform: "translate(-10px,12px) scale(0.97)" },
        },
      },
      animation: {
        floatY: "floatY 6s ease-in-out infinite",
        floatYSlow: "floatYSlow 8s ease-in-out infinite",
        pulseRing: "pulseRing 2.4s ease-out infinite",
        fadeUp: "fadeUp 0.6s ease-out both",
        blob: "blobDrift 18s ease-in-out infinite",
      },
      backgroundImage: {
        "hero-fade": "var(--hero-fade-bg)",
        "teal-grad": "var(--teal-grad-bg)",
        "teal-grad-soft":
          "linear-gradient(135deg, #007F74 0%, #16B8AA 100%)",
        "card-soft": "var(--card-soft-bg)",
        "dot-grid": "var(--dot-grid-bg)",
      },
      fontSize: {
        hero: ["clamp(2.4rem, 4.6vw, 4.2rem)", { lineHeight: "1.06", letterSpacing: "-0.02em" }],
        h1: ["clamp(2rem, 3vw, 2.75rem)", { lineHeight: "1.12", letterSpacing: "-0.02em" }],
        h2: ["clamp(1.6rem, 2.2vw, 2.25rem)", { lineHeight: "1.15", letterSpacing: "-0.015em" }],
      },
    },
  },
  plugins: [],
};

export default config;
