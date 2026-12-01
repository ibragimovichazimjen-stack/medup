const nodemailer = require("nodemailer");

// mahfiy malumotlar
const EMAIL_USER = 'shirinmohim8@gmail.com';
const EMAIL_PASSWORD  = 'josb vrlj qqxm exsn';

const transporter = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 587,
    secure: false,
    auth: {
        user: EMAIL_USER, //email bor
        pass: EMAIL_PASSWORD,
    },
});



async function sendMail(to, subject, text) {
    try {
        const info = await transporter.sendMail({
            from: EMAIL_USER,
            to: to,
            subject: subject,
            text: text
        });

        console.log("Email sent:", info.messageId);

    } catch (error) {
        console.log("Error:", error);
    }
}

module.exports =  { sendMail };