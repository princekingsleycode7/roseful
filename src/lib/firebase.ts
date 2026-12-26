import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  setDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { WorkspaceState } from '../domain/types';

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<{ ok: boolean; error?: string }> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    return { ok: false, error: msg };
  }
}

export async function signInWithGoogle(): Promise<void> {
  await signInWithPopup(auth, googleProvider);
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

/**
 * Persists school workspace state to Firestore under the tenant path.
 * Uses compact single-doc workspace state + mirrored school metadata so rules stay enforceable.
 */
export async function saveWorkspaceToFirestore(
  schoolId: string,
  ownerUid: string,
  state: WorkspaceState
): Promise<void> {
  const schoolPath = `schools/${schoolId}`;
  const memberPath = `schools/${schoolId}/memberships/${ownerUid}`;
  const workspacePath = `schools/${schoolId}/workspace/state`;

  try {
    await setDoc(
      doc(db, schoolPath),
      {
        id: schoolId,
        name: state.school.name.slice(0, 120),
        slug: state.school.slug.slice(0, 80),
        code: state.school.code.slice(0, 24),
        motto: state.school.motto.slice(0, 160),
        address: state.school.address.slice(0, 240),
        phone: state.school.phone.slice(0, 40),
        email: state.school.email.slice(0, 120),
        primaryColor: state.school.primaryColor.slice(0, 16),
        accentColor: state.school.accentColor.slice(0, 16),
        timezone: state.school.timezone,
        requireMfaForAdmins: state.school.requireMfaForAdmins,
        ownerId: ownerUid,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );

    await setDoc(
      doc(db, memberPath),
      {
        schoolId,
        userId: ownerUid,
        role: 'owner',
        status: 'active',
      },
      { merge: true }
    );

    await setDoc(doc(db, workspacePath), {
      payload: state,
      updatedAt: new Date().toISOString(),
      updatedBy: ownerUid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, workspacePath);
  }
}

export async function loadWorkspaceFromFirestore(schoolId: string): Promise<WorkspaceState | null> {
  const workspacePath = `schools/${schoolId}/workspace/state`;
  try {
    const snap = await getDoc(doc(db, workspacePath));
    if (!snap.exists()) return null;
    const data = snap.data() as { payload?: WorkspaceState };
    return data.payload ?? null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, workspacePath);
  }
}
