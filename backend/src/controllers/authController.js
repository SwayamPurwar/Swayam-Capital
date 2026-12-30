const UserModel = require("../models/UserModel");
const TempUser = require("../models/TempUserModel");
const jwt = require("jsonwebtoken");
const twilio = require("twilio");
const bcrypt = require("bcryptjs"); // Used for checking passwords securely
const crypto = require("crypto");

// ==========================================
// TWILIO INITIALIZATION
// ==========================================
let twilioClient;
try {
  if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) {
    twilioClient = new twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
  }
} catch (error) {
  console.log("⚠️ Twilio configuration is invalid.");
}

// ==========================================
// BREVO HTTP EMAIL HELPER FUNCTION
// ==========================================
async function sendEmailBrevo(toEmail, subject, textContent, htmlContent) {
  try {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'accept': 'application/json',
        'api-key': process.env.BREVO_API_KEY,
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        sender: { email: process.env.EMAIL_USER, name: 'Swayam Capital' }, 
        to: [{ email: toEmail }], 
        subject: subject,
        textContent: textContent,
        htmlContent: htmlContent
      })
    });
    
    const data = await response.json();
    if (!response.ok) throw new Error(JSON.stringify(data));
    console.log(`✅ Email sent to ${toEmail} via Brevo`);
  } catch (error) {
    console.error("❌ Email failed:", error.message);
    throw error;
  }
}

const escapeHtml = (value) => value.replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[character]));

// ==========================================
// 1. SIGNUP (Creates TempUser and sends OTP)
// ==========================================
module.exports.signup = async (req, res) => {
  try {
    const { email, password, name, phone } = req.body;
    const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    const normalizedName = typeof name === "string" ? name.trim() : "";
    const normalizedPhone = typeof phone === "string" ? phone.trim() : "";
    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) ||
      typeof password !== "string" || password.length < 8 ||
      !normalizedName ||
      !/^\d{10}$/.test(normalizedPhone)
    ) {
      return res.status(400).json({ message: "Enter a valid name, email, 10-digit phone number, and password of at least 8 characters." });
    }
    
    // Check if user already exists in Permanent DB
    const existingUser = await UserModel.findOne({ $or: [{ email: normalizedEmail }, { phone: normalizedPhone }] });
    if (existingUser) return res.status(400).json({ message: "Account already exists." });
    const existingPendingPhone = await TempUser.exists({ phone: normalizedPhone, email: { $ne: normalizedEmail } });
    if (existingPendingPhone) return res.status(409).json({ message: "A signup is already pending for this phone number." });

    // Generate 6-digit OTP
    const otp = crypto.randomInt(100000, 1000000).toString();
    const passwordHash = await bcrypt.hash(password, 10);

    // Save user details + plain text password to Temp DB 
    // (Password will be hashed later in verifyOtp before saving to Permanent DB)
    await TempUser.findOneAndUpdate(
      { email: normalizedEmail },
      { email: normalizedEmail, password: passwordHash, passwordIsHashed: true, name: normalizedName, phone: normalizedPhone, otp, otpExpiry: new Date(Date.now() + 10 * 60 * 1000), createdAt: Date.now() },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
    );

    // Send Email via Brevo
    await sendEmailBrevo(
        normalizedEmail,
        'Verify your Swayam Capital Account', 
        `Hello ${normalizedName}, your signup OTP is: ${otp}`,
        `<p>Hello ${escapeHtml(normalizedName)}, your signup OTP is: <strong>${otp}</strong></p>`
    );

    // Send SMS via Twilio
    if (twilioClient) {
      twilioClient.messages.create({
          body: `Swayam Capital Signup OTP: ${otp}`,
          from: process.env.TWILIO_PHONE_NUMBER,
          to: `+91${normalizedPhone}`
      }).then(() => console.log(`✅ SMS sent to ${phone}`))
        .catch(() => console.log("❌ SMS failed."));
    }

    res.status(201).json({ message: "OTP sent! Check your email." });

  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: "An account or signup is already using this email or phone number." });
    }
    console.error(error);
    res.status(500).json({ message: "Signup failed", error: error.message });
  }
};

// ==========================================
// 2. VERIFY OTP (Finalizes Signup ONLY)
// ==========================================
module.exports.verifyOtp = async (req, res) => {
  try {
    const { identifier, otp } = req.body;
    const normalizedIdentifier = typeof identifier === "string" ? identifier.trim() : "";
    const lookupIdentifier = normalizedIdentifier.includes("@") ? normalizedIdentifier.toLowerCase() : normalizedIdentifier;

    // Find the temporary user
    const tempUser = await TempUser.findOne({
      $or: [{ email: lookupIdentifier }, { phone: lookupIdentifier }]
    });

    if (tempUser && tempUser.otpExpiry && tempUser.otpExpiry.getTime() > Date.now()) {
      // Check if OTP matches
      if (tempUser.otp === otp) {
        
        // HASH THE PASSWORD BEFORE SAVING TO PERMANENT DB
        const passwordHash = tempUser.passwordIsHashed
          ? tempUser.password
          : await bcrypt.hash(tempUser.password, 10);

        // Move to Permanent Database
        const newUser = new UserModel({
          email: tempUser.email,
          password: passwordHash,
          name: tempUser.name,
          phone: tempUser.phone,
          walletBalance: 100000 
        });
        newUser.$locals.passwordIsHashed = true;
        
        await newUser.save();
        await TempUser.deleteOne({ _id: tempUser._id });

        // Generate Token
        const token = jwt.sign({ id: newUser._id }, process.env.JWT_SECRET, { expiresIn: "1d" });
        
        return res.json({ 
          message: "Signup successful! Welcome to Swayam Capital.", 
          token, 
          walletBalance: newUser.walletBalance 
        });
      } else {
        return res.status(400).json({ message: "Invalid OTP" });
      }
    }

    return res.status(404).json({ message: "User not found or session expired." });

  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Verification failed" });
  }
};

// ==========================================
// 3. LOGIN (Uses Password instead of OTP)
// ==========================================
module.exports.login = async (req, res) => {
  try {
    const { identifier, password } = req.body; 
    const normalizedIdentifier = typeof identifier === "string" ? identifier.trim() : "";
    const lookupIdentifier = normalizedIdentifier.includes("@") ? normalizedIdentifier.toLowerCase() : normalizedIdentifier;
    
    // Find user by Email OR Phone
    const user = await UserModel.findOne({
      $or: [{ email: lookupIdentifier }, { phone: lookupIdentifier }]
    });

    if (!user) return res.status(404).json({ message: "Account not found." });

    // Compare entered password with the hashed password in the database
    const isMatch = await bcrypt.compare(password, user.password);
    
    if (!isMatch) {
        return res.status(400).json({ message: "Invalid password." });
    }

    // Optional: Send Login Alert to Email
    sendLoginAlert(user);

    // Generate Token and Login
    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: "1d" });
    res.json({ message: "Login success!", token, walletBalance: user.walletBalance });

  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Internal Error" });
  }
};

// ==========================================
// HELPER: SEND LOGIN ALERT
// ==========================================
async function sendLoginAlert(user) {
  try {
    const loginTime = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
    await sendEmailBrevo(
      user.email, 
      '⚠️ Login Alert', 
      `New login detected at ${loginTime}.`,
      `<p>New login detected at ${loginTime}.</p>`
    );
  } catch (error) {
    console.error("Login alert email failed:", error.message);
  }
}
