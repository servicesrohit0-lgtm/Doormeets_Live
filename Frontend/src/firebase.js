/**
 * Firebase Configuration
 * Initialize Firebase for push notifications
 */

import { initializeApp } from 'firebase/app';
import { getMessaging, getToken, onMessage } from 'firebase/messaging';
import { getDatabase } from 'firebase/database';

// Firebase configuration from environment variables
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL
};

// Initialize Firebase
let app;
let messaging = null;
let db = null;

const isFirebaseDummy = 
  !firebaseConfig.apiKey || 
  firebaseConfig.apiKey.includes('dummy') || 
  !firebaseConfig.projectId || 
  firebaseConfig.projectId.includes('dummy');

try {
  if (!isFirebaseDummy) {
    app = initializeApp(firebaseConfig);
    messaging = getMessaging(app);
    db = getDatabase(app);
    console.log('✅ Firebase initialized successfully');
  } else {
    console.log('ℹ️ Firebase is configured with dummy keys. Messaging and Database features are disabled.');
  }
} catch (error) {
  console.error('❌ Firebase initialization failed:', error);
}

export { app, messaging, db, getToken, onMessage, isFirebaseDummy, firebaseConfig };
