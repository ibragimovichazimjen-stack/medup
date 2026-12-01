const nodemailer = require("nodemailer");

// .env orqqli ulanganda
// const EMAIL_USER = process.env.EMAIL_USER;
// const EMAIL_PASSWORD = process.env.EMAIL_PASSWORD;

// mahfiy malumotlar
const EMAIL_USER = 'shirinmohim8@gmail.com';
const EMAIL_PASSWORD  = 'josb vrlj qqxm exsn';


const transporter = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 587,
    secure: false,
    auth: {
        user: EMAIL_USER,
        pass: EMAIL_PASSWORD,
    },
});

async function sendMail(to, subject, text) {
    const info = await transporter.sendMail({
        from: EMAIL_USER,
        to,
        subject,
        text
    });

    console.log("Email sent:", info.messageId);

    return info;
}

module.exports = { sendMail };