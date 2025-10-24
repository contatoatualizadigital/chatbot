const express = require('express');
const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode');
const cors = require('cors');

const app = express();
app.use(express.json());
app.use(cors());

const PORT = process.env.PORT || 3000;
const API_KEY = process.env.API_KEY || 'sua-api-key-secreta-aqui';

// Armazenar sessões ativas
const sessions = new Map();
const qrCodes = new Map();

// Middleware de autenticação
const authenticate = (req, res, next) => {
    const apiKey = req.headers['x-api-key'];
    if (apiKey !== API_KEY) {
        return res.status(401).json({ error: 'API Key inválida' });
    }
    next();
};

// Criar nova sessão
app.post('/api/create-session', authenticate, async (req, res) => {
    try {
        const { session_id } = req.body;

        if (!session_id) {
            return res.status(400).json({ error: 'session_id é obrigatório' });
        }

        if (sessions.has(session_id)) {
            return res.status(400).json({ error: 'Sessão já existe' });
        }

        console.log(`📱 Criando sessão: ${session_id}`);

        const client = new Client({
            authStrategy: new LocalAuth({ clientId: session_id }),
            puppeteer: {
                headless: true,
                args: [
                    '--no-sandbox',
                    '--disable-setuid-sandbox',
                    '--disable-dev-shm-usage',
                    '--disable-accelerated-2d-canvas',
                    '--no-first-run',
                    '--no-zygote',
                    '--disable-gpu'
                ]
            }
        });

        // Evento: QR Code gerado
        client.on('qr', async (qr) => {
            console.log(`📲 QR Code gerado para ${session_id}`);
            try {
                const qrImage = await qrcode.toDataURL(qr);
                qrCodes.set(session_id, qrImage);
            } catch (err) {
                console.error('Erro ao gerar QR Code:', err);
            }
        });

        // Evento: Cliente pronto
        client.on('ready', () => {
            console.log(`✅ Sessão conectada: ${session_id}`);
            qrCodes.delete(session_id);
        });

        // Evento: Desconectado
        client.on('disconnected', (reason) => {
            console.log(`❌ Sessão desconectada: ${session_id} - Motivo: ${reason}`);
            sessions.delete(session_id);
            qrCodes.delete(session_id);
        });

        // Inicializar cliente
        await client.initialize();
        sessions.set(session_id, client);

        res.json({ success: true, session_id });
    } catch (error) {
        console.error('Erro ao criar sessão:', error);
        res.status(500).json({ error: error.message });
    }
});

// Obter QR Code
app.get('/api/qrcode/:session_id', authenticate, (req, res) => {
    try {
        const { session_id } = req.params;

        const qr = qrCodes.get(session_id);
        if (!qr) {
            return res.status(404).json({ error: 'QR Code não disponível' });
        }

        res.json({ success: true, qr_code: qr });
    } catch (error) {
        console.error('Erro ao buscar QR Code:', error);
        res.status(500).json({ error: error.message });
    }
});

// Enviar mensagem
app.post('/api/send-message', authenticate, async (req, res) => {
    try {
        const { session_id, phone, message } = req.body;

        if (!session_id || !phone || !message) {
            return res.status(400).json({ error: 'session_id, phone e message são obrigatórios' });
        }

        const client = sessions.get(session_id);
        if (!client) {
            return res.status(404).json({ error: 'Sessão não encontrada' });
        }

        const state = await client.getState();
        if (state !== 'CONNECTED') {
            return res.status(400).json({ error: 'WhatsApp não está conectado' });
        }

        console.log(`📤 Enviando mensagem de ${session_id} para ${phone}`);
        
        const result = await client.sendMessage(phone, message);

        res.json({ 
            success: true, 
            message_id: result.id.id 
        });
    } catch (error) {
        console.error('Erro ao enviar mensagem:', error);
        res.status(500).json({ error: error.message });
    }
});

// Desconectar sessão
app.post('/api/disconnect/:session_id', authenticate, async (req, res) => {
    try {
        const { session_id } = req.params;

        const client = sessions.get(session_id);
        if (!client) {
            return res.status(404).json({ error: 'Sessão não encontrada' });
        }

        console.log(`🔌 Desconectando sessão: ${session_id}`);
        
        await client.destroy();
        sessions.delete(session_id);
        qrCodes.delete(session_id);

        res.json({ success: true });
    } catch (error) {
        console.error('Erro ao desconectar:', error);
        res.status(500).json({ error: error.message });
    }
});

// Status da sessão
app.get('/api/status/:session_id', authenticate, async (req, res) => {
    try {
        const { session_id } = req.params;

        const client = sessions.get(session_id);
        if (!client) {
            return res.json({ status: 'disconnected' });
        }

        const state = await client.getState();
        const info = client.info;

        res.json({
            status: state === 'CONNECTED' ? 'connected' : 'connecting',
            phone_number: info ? info.wid.user : null,
            platform: info ? info.platform : null
        });
    } catch (error) {
        console.error('Erro ao verificar status:', error);
        res.status(500).json({ error: error.message });
    }
});

// Health check
app.get('/health', (req, res) => {
    res.json({ 
        status: 'ok', 
        sessions: sessions.size,
        timestamp: new Date().toISOString()
    });
});

app.listen(PORT, () => {
    console.log(`🚀 Servidor WhatsApp rodando na porta ${PORT}`);
    console.log(`🔑 API Key configurada: ${API_KEY.substring(0, 10)}...`);
});