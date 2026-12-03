import { createMomentsClient } from './supabase-client.js';

export const customerStorageKey = 'moments-customer-session';

export async function sendClientLink(email) {
  const sender = createMomentsClient('moments-invite-sender', { persistSession: false, autoRefreshToken: false });
  const { error } = await sender.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: new URL('./cliente.html', import.meta.url).href }
  });
  if (error) throw error;
}

export async function inviteClient(client, albumId, email) {
  const { error } = await client.rpc('moments_assign_client', { target_album: albumId, client_email: email });
  if (error) return 'No se pudo asignar el correo. Comprueba el acceso al álbum y la migración de clientes.';
  try {
    await sendClientLink(email);
    return 'Invitación solicitada para ' + email + '.';
  } catch {
    return 'El correo quedó asignado, pero Supabase no pudo enviar la invitación. Revisa el correo saliente o vuelve a intentarlo.';
  }
}
