export default async function handler(req, res) {
    const { url } = req.query;

    if (!url) {
        return res.status(400).json({ error: 'Falta el parámetro URL' });
    }

    try {
        // Vercel hace la petición directamente desde sus servidores (evita CORS)
        const fetchResponse = await fetch(url);

        if (!fetchResponse.ok) {
            return res.status(fetchResponse.status).json({ error: `Drive devolvió error ${fetchResponse.status}` });
        }

        const arrayBuffer = await fetchResponse.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);

        // Obligamos a que la respuesta sea tratada como un archivo PDF
        res.setHeader('Content-Type', 'application/pdf');

        return res.status(200).send(buffer);
    } catch (error) {
        console.error('Error interno del proxy:', error);
        return res.status(500).json({ error: 'Fallo al procesar la descarga en el servidor' });
    }
}