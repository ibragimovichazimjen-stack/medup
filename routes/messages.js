const express = require('express');
const router = express.Router();

const { sendMail } = require('../utils/mailer');

// POST /messages
router.post('/', async (req, res) => {
    try {
        const { name, email, text } = req.body;

        if (!name || !email || !text) {
            return res.status(400).json({
                success: false,
                message: 'Barcha maydonlarni to‘ldiring'
            });
        }

        const subject = `Yangi xabar — ${name}`;

        const message = `
Yangi xabar keldi!

Ism: ${name}
Email: ${email}

Xabar:
${text}
        `;

        await sendMail(
            // process.env.MAIL_TO,
            email,
            subject,
            message
        );

        res.status(200).json({
            success: true,
            message: 'Email muvaffaqiyatli yuborildi!'
        });

    } catch (error) {
        console.error('Email yuborishda xato:', error);

        res.status(500).json({
            success: false,
            message: 'Email yuborilmadi'
        });
    }
});

module.exports = router;