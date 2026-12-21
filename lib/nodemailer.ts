import nodemailer from 'nodemailer';

// Create transporter (using Gmail as example)
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_APP_PASSWORD, 
  },
});

export async function sendEmailNodemailer({ 
  to, 
  subject, 
  html 
}: { 
  to: string; 
  subject: string; 
  html: string; 
}) {
  try {
    const mailOptions = {
      from: `LaundryGo <${process.env.EMAIL_USER}>`,
      to,
      subject,
      html,
    };

    const result = await transporter.sendMail(mailOptions);
    
    return result;
  } catch (error) {
    console.error('Nodemailer error:', error);
    throw error;
  }
}