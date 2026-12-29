"use client";

import { getApp, getApps, initializeApp } from "firebase/app";
import {
  GoogleAuthProvider,
  getAuth,
  signInWithPopup,
  type Auth,
} from "firebase/auth";

/**
 * Firebase Web SDK — used ONLY to obtain a Google ID token.
 * No Firestore / Realtime Database is imported or initialized.
 */

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

let auth: Auth | null = null;
const GOOGLE_SESSION_TIMEOUT_MS = 15_000;

export function isFirebaseConfigured(): boolean {
  return Boolean(firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId && firebaseConfig.appId);
}

function getFirebaseAuth(): Auth {
  if (!isFirebaseConfigured()) {
    throw new Error("Google sign-in is not configured.");
  }
  if (!auth) {
    const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
    auth = getAuth(app);
  }
  return auth;
}

export type GoogleSignInResult =
  | { ok: true; idToken: string }
  | { ok: false; message: string; cancelled?: boolean };

export async function signInWithGoogle(): Promise<GoogleSignInResult> {
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });

    const result = await signInWithPopup(getFirebaseAuth(), provider);
    const idToken = await result.user.getIdToken();
    return { ok: true, idToken };
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error
        ? String((error as { code?: unknown }).code)
        : "";

    if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
      return { ok: false, cancelled: true, message: "Google sign-in was cancelled." };
    }
    if (code === "auth/unauthorized-domain") {
      return {
        ok: false,
        message: "This domain is not authorised for Google sign-in. Add it in Firebase Authorized domains.",
      };
    }
    if (code === "auth/popup-blocked") {
      return { ok: false, message: "The Google popup was blocked. Allow popups for this site and try again." };
    }
    if (code === "auth/operation-not-allowed") {
      return {
        ok: false,
        message: "Google sign-in is not enabled in Firebase. Enable it under Authentication → Sign-in method → Google.",
      };
    }
    if (code === "auth/api-key-not-valid" || code === "auth/invalid-api-key") {
      return {
        ok: false,
        message: "Firebase rejected the web API key. Check the Firebase web app configuration and restart the frontend.",
      };
    }
    if (code === "auth/configuration-not-found") {
      return {
        ok: false,
        message: "Firebase Authentication is not configured for this project. Check the Firebase sign-in settings.",
      };
    }
    if (code === "auth/network-request-failed") {
      return {
        ok: false,
        message: "Could not reach Firebase. Check your connection and try again.",
      };
    }

    return {
      ok: false,
      message: "Google sign-in could not be completed. Please try again.",
    };
  }
}

export async function exchangeGoogleIdToken(idToken: string): Promise<Response> {
  const controller = new AbortController();
  const timeout = window.setTimeout(
    () => controller.abort(),
    GOOGLE_SESSION_TIMEOUT_MS
  );

  try {
    return await fetch("/api/auth/google", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      credentials: "include",
      signal: controller.signal,
      body: JSON.stringify({ idToken }),
    });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(
        "Google authenticated you, but Medora's server did not respond. Please try again."
      );
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}
