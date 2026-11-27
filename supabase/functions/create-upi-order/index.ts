// Supabase Edge Function for Automated UPI Gateway Orders
// Optimized for modern Deno and Supabase environment

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req: Request) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    // 1. Parse and validate request body
    const body = await req.json().catch(() => ({}));
    const { batch_id, batch_slug, amount_inr, user_id } = body;

    if (!batch_id || !amount_inr || !user_id) {
      return new Response(
        JSON.stringify({ error: 'Missing required fields: batch_id, amount_inr, and user_id are mandatory.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 2. Load environment secrets
    const baseUrl = Deno.env.get('UPI_GATEWAY_BASE_URL')?.replace(/\/$/, '');
    const apiKey = Deno.env.get('UPI_GATEWAY_API_KEY');

    if (!baseUrl || !apiKey) {
      console.error('Configuration Error: UPI_GATEWAY_BASE_URL or UPI_GATEWAY_API_KEY is missing.');
      return new Response(
        JSON.stringify({ error: 'Gateway integration is not configured on the server.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 3. Generate a unique reference ID (Safe length for most Indian gateways: max 40 chars)
    // Format: SL-[8-char-batch]-[8-char-user]-[short-timestamp]
    const shortBatch = String(batch_id).split('-')[0];
    const shortUser = String(user_id).split('-')[0];
    const timestamp = Date.now().toString(36).toUpperCase();
    const referenceId = `SL-${shortBatch}-${shortUser}-${timestamp}`.slice(0, 40);

    // 4. Request order from external UPI Gateway
    const gatewayRes = await fetch(`${baseUrl}/api/v1/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        amount: amount_inr,
        currency: 'INR',
        reference_id: referenceId,
        description: `Enrollment for ${batch_slug || 'batch'}`,
        metadata: { batch_id, user_id },
      }),
    });

    // 5. Handle Gateway Response
    const data = await gatewayRes.json().catch(() => null);

    if (!gatewayRes.ok || !data) {
      console.error('Gateway Response Error:', data);
      return new Response(
        JSON.stringify({ 
          error: data?.message || data?.error || 'The UPI gateway returned an error.',
          details: !gatewayRes.ok ? `Status: ${gatewayRes.status}` : 'Invalid JSON response'
        }), 
        {
          status: gatewayRes.status === 200 ? 500 : gatewayRes.status,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    // 6. Return order details to frontend
    return new Response(
      JSON.stringify({
        order_id: data.order_id || data.id,
        upi_intent: data.upi_intent || null,
        reference_id: referenceId,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (err) {
    console.error('Edge Function Exception:', err.message);
    return new Response(
      JSON.stringify({ error: 'An internal server error occurred while processing the order.' }), 
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
});
