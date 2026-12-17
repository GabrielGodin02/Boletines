// Retirada: las invitaciones ahora son enlaces (create_invite + join-invite) y respetan el límite del plan.
Deno.serve(() => new Response(JSON.stringify({ error: 'Esta función fue reemplazada por las invitaciones con enlace.' }), { status: 410, headers: { 'Content-Type': 'application/json' } }));
