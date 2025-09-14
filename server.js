const express = require("express");
const { createClient } = require("@supabase/supabase-js");
const cors = require("cors");
const { google } = require("googleapis");
const path = require("path");
require("dotenv").config();
const sgMail = require("@sendgrid/mail");
const { error } = require("console");
const SENDGRID_API_KEY = process.env.SENDGRID_API_KEY;
const SENDGRID_FROM = process.env.SENDGRID_FROM; // must be a verified sender in SendGrid
if (!SENDGRID_API_KEY) {
  console.warn("SENDGRID_API_KEY not set. /test-email will be disabled.");
} else {
  sgMail.setApiKey(SENDGRID_API_KEY);
}

const auth = new google.auth.GoogleAuth({
  keyFile: "credentials.json",
  scopes: "https://www.googleapis.com/auth/drive",
});

const app = express();
const port = process.env.PORT || 3000; // Use environment variable with fallback

// Environment variables should be used instead of hardcoded credentials
const SUPABASE_URL =
  process.env.SUPABASE_URL || "https://zlmrtqwyiqzcyhftplhz.supabase.co";
const SUPABASE_KEY =
  process.env.SUPABASE_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpsbXJ0cXd5aXF6Y3loZnRwbGh6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDk1NTk2MzYsImV4cCI6MjA2NTEzNTYzNn0.1JUEPNsXEpEtvceV2z9lgDVhlLdPzYwgpQ48OU5ewsU";
const JWT_SECRET =
  process.env.JWT_SECRET ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpsbXJ0cXd5aXF6Y3loZnRwbGh6Iiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc0OTU1OTYzNiwiZXhwIjoyMDY1MTM1NjM2fQ.7OdR6AQrpplwK-MZkc9UuCLAetY04YyqrSWLcpLLn2Y";

// Initialize Supabase
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
  },
});

// Google Sheets function
async function accessSpreadsheet() {
  try {
    const client = await auth.getClient();
    const sheets = google.sheets({ version: "v4", auth: client });
    const spreadsheetId = "1sM0vt4OKiSwrw1KtU1o10LrxPfPG1S_90cy1KMXRBxU";
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: "Sheet!A1:D10",
    });
    const rows = res.data.values;
    console.log("Rows:", rows);

    // Convert rows to a more usable format
    if (rows && rows.length > 0) {
      const headers = rows[0];
      const data = rows.slice(1).map((row) => {
        const obj = {};
        headers.forEach((header, index) => {
          obj[header] = row[index];
        });
        return obj;
      });
      return data;
    }
    return [];
  } catch (error) {
    console.error("Error accessing spreadsheet:", error);
    return [];
  }
}

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));
app.use("/university-login-page", express.static(path.join(__dirname)));

// Avoid favicon 404 noise
app.get("/favicon.ico", (req, res) => res.status(204).end());

// NEW ENDPOINT: Check if user email exists in form responses
app.get("/check-registration", async (req, res) => {
  try {
    const { email } = req.query;

    if (!email) {
      return res.status(400).json({ error: "Email parameter is required" });
    }

    console.log("Checking registration for email:", email);

    const { data, error } = await supabase
      .from("form_responses")
      .select("email")
      .eq("email", email.toLowerCase())
      .limit(1);

    if (error) {
      console.error("Database error:", error);
      throw error;
    }

    console.log("Database query result:", {
      data,
      exists: data && data.length > 0,
    });

    res.json({
      exists: data && data.length > 0,
      email: email,
    });
  } catch (err) {
    console.error("Server error in check-registration:", err.message);
    res.status(500).json({
      error: "Failed to check registration status",
      details: err.message,
    });
  }
});

// Get user details by email
app.get("/user-details", async (req, res) => {
  try {
    const { email } = req.query;

    if (!email) {
      return res.status(400).json({ error: "Email parameter is required" });
    }

    const { data, error } = await supabase
      .from("form_responses")
      .select(
        `
        firstname,
        lastname,
        middlename,
        suffix,
        birth_date,
        age,
        birth_place,
        gender,
        citizenship,
        civilstatus,
        religion, 
        ethnicity,
        last_school_attended,
        strand_taken,
        school_address,
        school_type,
        year_graduated,
        father,
        father_occupation,
        mother,
        mother_occupation,
        timestamp,
        parent_number,
        family_income,
        email,
        mobile_number,
        preferred_course,
        admission_id,
        preferred_course, 
        alter_course_1, 
        alter_course_2,
        street,
        baranggay,
        municipality, 
        province,
        home_address
      `
      )
      .eq("email", email.toLowerCase())
      .limit(1);

    if (error) throw error;

    if (data && data.length > 0) {
      res.json({
        exists: true,
        user: data[0],
      });
    } else {
      res.json({
        exists: false,
        message: "User not found in registration database",
      });
    }
  } catch (err) {
    console.error("Server error in user-details:", err.message);
    res.status(500).json({
      error: "Failed to fetch user details",
      details: err.message,
    });
  }
});

// Delete user by email
app.delete("/user-details", async (req, res) => {
  try {
    const { email } = req.query;

    if (!email) {
      return res.status(400).json({ error: "Email parameter is required" });
    }

    // First, check if the user exists
    const { data: userData, error: checkError } = await supabase
      .from("form_responses")
      .select("email")
      .eq("email", email.toLowerCase())
      .limit(1);

    if (checkError) throw checkError;

    if (!userData || userData.length === 0) {
      return res.status(404).json({
        error: "User not found",
        message: "No user found with the provided email address"
      });
    }

    // Delete the user
    const { data, error } = await supabase
      .from("form_responses")
      .delete()
      .eq("email", email.toLowerCase());

    if (error) throw error;

    res.json({
      success: true,
      message: "User successfully deleted",
      deleted_email: email.toLowerCase()
    });

  } catch (err) {
    console.error("Server error in user deletion:", err.message);
    res.status(500).json({
      error: "Failed to delete user",
      details: err.message,
    });
  }
});

// Fetching users - newest first (default)
app.get("/applicants", async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("form_responses")
      .select(
        "firstname, middlename, lastname, timestamp, admission_id, preferred_course, applicant_status, email"
      )
      .order("timestamp", { ascending: false });

    if (error) throw error;

    if (data && data.length > 0) {
      res.json(data);
    } else {
      res.status(404).json({ msg: "No applicants found!" });
    }
  } catch (err) {
    console.error("Server error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// Fetching total applicants count
app.get("/applicants/num", async (req, res) => {
  try {
    const { count, error } = await supabase
      .from("form_responses")
      .select("*", { count: "exact", head: true });

    if (error) throw error;

    res.json({ total_applicants: count });
  } catch (err) {
    console.error("Server error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// Fetching users - oldest first
app.get("/applicants/old", async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("form_responses")
      .select("firstname, middlename, lastname, timestamp")
      .order("timestamp", { ascending: true });

    if (error) throw error;

    if (data && data.length > 0) {
      res.json(data);
    } else {
      res.status(404).json({ msg: "No applicants found!" });
    }
  } catch (err) {
    console.error("Server error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// Fetching admission IDs
app.get("/admission_id", async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("form_responses")
      .select("admission_id");

    if (error) throw error;

    if (data && data.length > 0) {
      res.json(data);
    } else {
      res.status(404).json({ msg: "No applicants found!" });
    }
  } catch (err) {
    console.error("Server error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// Fetching preferred courses
app.get("/preferred_course", async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("form_responses")
      .select("preferred_course");

    if (error) throw error;

    if (data && data.length > 0) {
      res.json(data);
    } else {
      res.status(404).json({ msg: "No applicants found!" });
    }
  } catch (err) {
    console.error("Server error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// Fetching mobile numbers
app.get("/mobile_number", async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("form_responses")
      .select("mobile_number");

    if (error) throw error;

    if (data && data.length > 0) {
      res.json(data);
    } else {
      res.status(404).json({ msg: "No applicants found!" });
    }
  } catch (err) {
    console.error("Server error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// Fetching alternative course 1
app.get("/alter_course_1", async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("form_responses")
      .select("alter_course_1");

    if (error) throw error;

    if (data && data.length > 0) {
      res.json(data);
    } else {
      res.status(404).json({ msg: "No applicants found!" });
    }
  } catch (err) {
    console.error("Server error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// Fetching alternative course 2
app.get("/alter_course_2", async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("form_responses")
      .select("alter_course_2");

    if (error) throw error;

    if (data && data.length > 0) {
      res.json(data);
    } else {
      res.status(404).json({ msg: "No applicants found!" });
    }
  } catch (err) {
    console.error("Server error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// Course-specific applicant counts
const courseEndpoints = [
  { path: "compsci", course: "BS-Computer Science" },
  { path: "associate", course: "Associate in Computer Science" },
  { path: "coe", course: "BS-Computer Engineering" },
  { path: "nursing", course: "BS-Nursing" },
  { path: "psychology", course: "BS-Psychology" },
  { path: "accountancy", course: "BS-Accountancy" },
  { path: "tourism", course: "BS-Tourism Management" },
  { path: "hm", course: "BS-Hospitality Management" },
  { path: "educ", course: "BS-Education" },
];

courseEndpoints.forEach(({ path, course }) => {
  app.get(`/applicant/preferred/${path}`, async (req, res) => {
    try {
      const { count, error } = await supabase
        .from("form_responses")
        .select("*", { count: "exact", head: true })
        .eq("preferred_course", course);

      if (error) throw error;

      res.json({ preferred_course: course, total_applicants: count });
    } catch (err) {
      console.error("Server error:", err.message);
      res.status(500).json({ error: err.message });
    }
  });
});

// Add this temporary endpoint to see what course values exist
app.get("/debug-courses", async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("form_responses")
      .select("preferred_course")
      .limit(50);

    if (error) throw error;

    // Count occurrences of each course
    const courseCounts = {};
    data.forEach((item) => {
      const course = item.preferred_course;
      courseCounts[course] = (courseCounts[course] || 0) + 1;
    });

    res.json(courseCounts);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Fetching profile screen data
app.get("/profile", async (req, res) => {
  try {
    const { data, error } = await supabase.from("form_responses").select(`
        firstname,
        suffix,
        middlename,
        lastname,
        mobile_number,
        preferred_course,
        alter_course_1,
        alter_course_2
      `);

    if (error) throw error;

    if (data && data.length > 0) {
      const formattedData = data.map((applicant) => ({
        fullname: `${applicant.firstname} ${applicant.suffix || ""} ${
          applicant.middlename
        } ${applicant.lastname}`
          .replace(/\s+/g, " ")
          .trim(),
        mobile_number: applicant.mobile_number,
        preferred_course: applicant.preferred_course,
        alter_course_1: applicant.alter_course_1,
        alter_course_2: applicant.alter_course_2,
      }));

      res.json(formattedData);
    } else {
      res.status(404).json({ msg: "No applicants found!" });
    }
  } catch (err) {
    console.error("Server error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// Search endpoint
app.get("/search", async (req, res) => {
  try {
    const {
      admission_id,
      firstname,
      strand_taken,
      preferred_course,
      alter_course_1,
      alter_course_2,
    } = req.query;

    const filters = [];

    if (admission_id) filters.push(`admission_id.eq.${admission_id}`);
    if (firstname) filters.push(`firstname.ilike.%${firstname}%`);
    if (strand_taken) filters.push(`strand_taken.ilike.%${strand_taken}%`);
    if (preferred_course)
      filters.push(`preferred_course.ilike.%${preferred_course}%`);
    if (alter_course_1)
      filters.push(`alter_course_1.ilike.%${alter_course_1}%`);
    if (alter_course_2)
      filters.push(`alter_course_2.ilike.%${alter_course_2}%`);

    if (filters.length === 0) {
      return res
        .status(400)
        .json({ error: "At least one search parameter is required." });
    }

    const { data, error } = await supabase
      .from("form_responses")
      .select("*")
      .or(filters.join(","));

    if (error) throw error;

    if (data && data.length > 0) {
      res.json(data);
    } else {
      res.status(404).json({ msg: "No matching applicant found." });
    }
  } catch (err) {
    console.error("Search error:", err.message);
    res
      .status(500)
      .json({ error: "Internal server error", details: err.message });
  }
});

// Full address endpoint
app.get("/full-address", async (req, res) => {
  try {
    const { email } = req.query;

    if (!email) {
      return res.status(400).json({
        success: false,
        message: "Email parameter is required.",
      });
    }

    const { data, error } = await supabase
      .from("form_responses")
      .select("street, baranggay, municipality, province, home_address")
      .eq("email", email.toLowerCase());

    if (error) throw error;

    if (data && data.length > 0) {
      res.json(data);
    } else {
      res.status(404).json({ msg: "No applicants found!" });
    }
  } catch (err) {
    console.error("Server error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// Applicant details by admission ID
app.get("/applicant-details/:admission_id", async (req, res) => {
  try {
    const { admission_id } = req.params;

    if (!admission_id) {
      return res.status(400).json({ error: "Admission ID is required" });
    }

    const { data, error } = await supabase
      .from("form_responses")
      .select(
        `
        firstname,
        lastname,
        middlename,
        suffix,
        birth_date,
        age,
        birth_place,
        gender,
        citizenship,
        civilstatus,
        religion, 
        ethnicity,
        last_school_attended,
        strand_taken,
        school_address,
        school_type,
        year_graduated,
        father,
        father_occupation,
        mother,
        mother_occupation,
        timestamp,
        parent_number,
        family_income,
        email,
        mobile_number,
        preferred_course,
        admission_id,
        alter_course_1, 
        alter_course_2,
        street,
        baranggay,
        municipality, 
        province,
        home_address,
        applicant_status
      `
      )
      .eq("admission_id", admission_id)
      .limit(1);

    if (error) throw error;

    if (data && data.length > 0) {
      res.json({
        exists: true,
        applicant: data[0],
      });
    } else {
      res.json({
        exists: false,
        message: "Applicant not found in registration database",
      });
    }
  } catch (err) {
    console.error("Server error in applicant-details:", err.message);
    res.status(500).json({
      error: "Failed to fetch applicant details",
      details: err.message,
    });
  }
});

// Get all uploaded files of an applicant
app.get("/applicant-files/:admission_id", async (req, res) => {
  try {
    const { admission_id } = req.params;
    const applicantFolder = `applicant_${admission_id}`;

    async function listFilesRecursively(folderPath) {
      const { data: items, error } = await supabase.storage
        .from("uploads")
        .list(folderPath);

      if (error) {
        console.error(`Error listing files in ${folderPath}:`, error);
        return [];
      }

      let allFiles = [];

      for (const item of items) {
        if (item.id) {
          // It's a file
          allFiles.push(`${folderPath}/${item.name}`);
        } else if (item.name) {
          // It's a folder
          const subfolderFiles = await listFilesRecursively(
            `${folderPath}/${item.name}`
          );
          allFiles = allFiles.concat(subfolderFiles);
        }
      }

      return allFiles;
    }

    const filePaths = await listFilesRecursively(applicantFolder);

    if (filePaths.length === 0) {
      return res.json({
        message: "No files uploaded for this applicant",
        files: {},
      });
    }

    const results = {};
    for (const path of filePaths) {
      const { data: urlData, error: urlError } = await supabase.storage
        .from("uploads")
        .createSignedUrl(path, 3600);

      if (urlError) {
        console.error(`Error creating signed URL for ${path}:`, urlError);
        results[path] = null;
      } else {
        results[path] = urlData.signedUrl;
      }
    }

    res.json(results);
  } catch (err) {
    console.error("Server error:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// Helper function for file retrieval
async function getApplicantFile(admission_id, folderName, fileType) {
  const folderPath = `applicant_${admission_id}/${folderName}`;

  const { data: files, error } = await supabase.storage
    .from("uploads")
    .list(folderPath);

  if (error) throw error;

  if (!files || files.length === 0) {
    return null;
  }

  const file = files.find((f) => f.name && !f.id); // Find actual files

  if (!file) {
    return null;
  }

  const { data: publicUrlData } = supabase.storage
    .from("uploads")
    .getPublicUrl(`${folderPath}/${file.name}`);

  return publicUrlData.publicUrl;
}

// File retrieval endpoints
const fileTypes = [
  { endpoint: "photo", folder: "applicant_uploads_2x2", name: "2x2 photo" },
  {
    endpoint: "transcript",
    folder: "applicant_uploads_transcript",
    name: "transcript",
  },
  {
    endpoint: "goodmoral",
    folder: "applicant_uploads_good_moral",
    name: "good moral",
  },
  {
    endpoint: "medical",
    folder: "applicant_uploads_medical_certificate",
    name: "medical certificate",
  },
  {
    endpoint: "birthcert",
    folder: "applicant_uploads_psa",
    name: "birth certificate",
  },
];

fileTypes.forEach(({ endpoint, folder, name }) => {
  app.get(`/applicant-${endpoint}/:admission_id`, async (req, res) => {
    try {
      const { admission_id } = req.params;
      const url = await getApplicantFile(admission_id, folder, name);

      if (!url) {
        return res.status(404).json({
          success: false,
          message: `No ${name} found for this applicant.`,
        });
      }

      res.json({ success: true, url });
    } catch (err) {
      console.error(`Error fetching applicant ${name}:`, err.message);
      res
        .status(500)
        .json({ success: false, error: `Failed to fetch ${name}.` });
    }
  });
});

app.get("/applicant-documents/:admission_id/photo", (req, res) => {
  const { admission_id } = req.params;
  if (!admission_id) {
    return res.status(400).send("Admission ID is required");
  }

  const baseUrl = `${SUPABASE_URL}/storage/v1/object/public/uploads`;
  const photoUrl = `${baseUrl}/applicant_${admission_id}/applicant_uploads_2x2/2x2.jpg`;

  res.json({ photo: photoUrl });
});

// Get applicant transcript
app.get("/applicant-documents/:admission_id/transcript", (req, res) => {
  const { admission_id } = req.params;
  if (!admission_id) {
    return res.status(400).send("Admission ID is required");
  }

  const baseUrl = `${SUPABASE_URL}/storage/v1/object/public/uploads`;
  const transcriptUrl = `${baseUrl}/applicant_${admission_id}/applicant_uploads_transcript/transcript.jpg`;

  res.json({ transcript: transcriptUrl });
});

// Get applicant good moral certificate
app.get("/applicant-documents/:admission_id/good-moral", (req, res) => {
  const { admission_id } = req.params;
  if (!admission_id) {
    return res.status(400).send("Admission ID is required");
  }

  const baseUrl = `${SUPABASE_URL}/storage/v1/object/public/uploads`;
  const goodMoralUrl = `${baseUrl}/applicant_${admission_id}/applicant_uploads_good_moral/good_moral.jpg`;

  res.json({ good_moral: goodMoralUrl });
});

// Get applicant PSA birth certificate
app.get("/applicant-documents/:admission_id/psa", (req, res) => {
  const { admission_id } = req.params;
  if (!admission_id) {
    return res.status(400).send("Admission ID is required");
  }

  const baseUrl = `${SUPABASE_URL}/storage/v1/object/public/uploads`;
  const psaUrl = `${baseUrl}/applicant_${admission_id}/applicant_uploads_psa/birth_certificate.jpg`;

  res.json({ psa: psaUrl });
});

// Get applicant medical certificate
app.get(
  "/applicant-documents/:admission_id/medical-certificate",
  (req, res) => {
    const { admission_id } = req.params;
    if (!admission_id) {
      return res.status(400).send("Admission ID is required");
    }

    const baseUrl = `${SUPABASE_URL}/storage/v1/object/public/uploads`;
    const medicalCertificateUrl = `${baseUrl}/applicant_${admission_id}/applicant_uploads_medical_certificate/medical_certificate.jpg`;

    res.json({ medical_certificate: medicalCertificateUrl });
  }
);

// Assuming 'app' is your Express application instance
// And 'connection' is your database connection object (e.g., from 'mysql' or 'pg' library)

app.patch("/applicant-status/:admissionId", async (req, res) => {
  const { admissionId } = req.params;
  const { status } = req.body;

  const validStatuses = ["accepted", "rejected", "on-hold", "pending"];
  if (!validStatuses.includes(status)) {
    return res
      .status(400)
      .json({ success: false, message: "Invalid status provided." });
  }

  try {
    const { data, error } = await supabase
      .from("form_responses")
      .update({ applicant_status: status })
      .eq("admission_id", admissionId)
      .select(); // 👈 force Supabase to return updated row(s)

    console.log("Supabase update result:", { data, error });

    if (error) {
      console.error("Supabase update error:", error);
      return res
        .status(500)
        .json({
          success: false,
          message: "Failed to update applicant status.",
        });
    }

    if (!data || data.length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "Applicant not found." });
    }

    res.json({
      success: true,
      message: "Applicant status updated successfully.",
      updated: data,
    });
  } catch (err) {
    console.error("Server error:", err);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

app.get("/applicant-status", async (req, res) => {
  try {
    const { email } = req.query;

    if (!email) {
      return res.status(400).json({
        success: false,
        message: "Email is required.",
      });
    }

    const { data, error } = await supabase
      .from("form_responses")
      .select("applicant_status")
      .eq("email", email.toLowerCase())
      .limit(1);

    if (error) {
      console.error("Database fetch error:", error);
      return res.status(500).json({
        success: false,
        message: "Failed to fetch applicant status.",
      });
    }

    if (!data || data.length === 0) {
      return res.json({
        success: false,
        message: "Applicant not found.",
      });
    }

    res.json({
      success: true,
      status: data[0].applicant_status,
    });
  } catch (err) {
    console.error("Server error:", err.message);
    res.status(500).json({
      success: false,
      message: "Internal server error.",
    });
  }
});

app.get("/test-email", async (req, res) => {
  try {
    if (!process.env.SENDGRID_API_KEY) {
      return res
        .status(500)
        .send(
          "SendGrid not configured. Set SENDGRID_API_KEY environment variable."
        );
    }
    if (!SENDGRID_FROM) {
      return res
        .status(500)
        .send(
          "Sender email not configured. Set SENDGRID_FROM to a verified sender in SendGrid."
        );
    }

    const to = req.query.to || "nicolereeyn8@gmail.com"; // allow overriding via ?to=

    const msg = {
      to,
      from: SENDGRID_FROM, // must match a verified Single Sender or authenticated domain
      subject: "Test Email from SendGrid",
      text: "This is a test email sent from your Node.js app using SendGrid.",
      html: "<strong>This is a test email sent from your Node.js app using SendGrid.</strong>",
    };

    const [response] = await sgMail.send(msg);
    res.send(
      `Test email queued successfully to ${to}. SendGrid status: ${
        response && response.statusCode
      }`
    );
  } catch (error) {
    console.error(
      "Error sending test email:",
      error && error.message ? error.message : error
    );
    if (error && error.response && error.response.body) {
      console.error("SendGrid response body:", error.response.body);
      return res.status(500).json({
        message: "Failed to send test email.",
        sendgrid_error: error.response.body,
      });
    }
    res.status(500).send("Failed to send test email.");
  }
});

// 📌 GET notifications by admission_id
app.get("/notifications/:admission_id", async (req, res) => {
  try {
    const { admission_id } = req.params;
    const { page = 1, limit = 10 } = req.query; // allow ?page=2&limit=10
    const offset = (page - 1) * limit;

    const { data, error, count } = await supabase
      .from("notifications")
      .select("notification_id, message, is_read, created_at", {
        count: "exact",
      })
      .eq("admission_id", admission_id)
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) {
      console.error("Database fetch error:", error);
      return res
        .status(500)
        .json({ success: false, message: "Failed to fetch notifications." });
    }

    return res.json({
      success: true,
      admission_id,
      page: Number(page),
      limit: Number(limit),
      total: count,
      notifications: data || [],
    });
  } catch (err) {
    console.error("Error fetching notifications:", err.message || err);
    return res
      .status(500)
      .json({ success: false, message: "Internal server error." });
  }
});

// Send email to a registered user by email
app.post("/send-email", async (req, res) => {
  try {
    if (!process.env.SENDGRID_API_KEY) {
      return res
        .status(500)
        .json({
          success: false,
          message: "SendGrid not configured. Set SENDGRID_API_KEY.",
        });
    }
    if (!SENDGRID_FROM) {
      return res
        .status(500)
        .json({
          success: false,
          message: "Sender email not configured. Set SENDGRID_FROM.",
        });
    }

    const { email, subject, text, html } = req.body || {};
    if (!email) {
      return res
        .status(400)
        .json({
          success: false,
          message: "'email' is required in request body.",
        });
    }

    const normalizedEmail = String(email).toLowerCase().trim();

    // ✅ Find the applicant by email
    const { data, error } = await supabase
      .from("form_responses")
      .select("admission_id, firstname, middlename, lastname, suffix, email")
      .eq("email", normalizedEmail)
      .limit(1);

    if (error) {
      console.error("Database fetch error:", error);
      return res
        .status(500)
        .json({
          success: false,
          message: "Failed to verify recipient in database.",
        });
    }

    if (!data || data.length === 0) {
      return res
        .status(404)
        .json({
          success: false,
          message: "Recipient email not found in database.",
        });
    }

    const user = data[0];
    const fullName = `${user.firstname || ""} ${user.suffix || ""} ${
      user.middlename || ""
    } ${user.lastname || ""}`
      .replace(/\s+/g, " ")
      .trim();

    const msg = {
      to: normalizedEmail,
      from: SENDGRID_FROM,
      subject: subject || "Notification",
      text:
        text ||
        `Hello ${
          fullName || "applicant"
        },\n\nThis is a notification from the admissions system.`,
      html:
        html ||
        `<p>Hello ${
          fullName || "applicant"
        },</p><p>This is a notification from the admissions system.</p>`,
    };

    // ✅ Send the email
    const [response] = await sgMail.send(msg);
    const messageId =
      response &&
      response.headers &&
      (response.headers["x-message-id"] ||
        response.headers["x-message-id".toLowerCase()]);

    // ✅ Save notification to DB
    const { error: insertError } = await supabase.from("notifications").insert([
      {
        admission_id: user.admission_id,
        message:
          text ||
          `Hello ${
            fullName || "applicant"
          }, This is a notification from the admissions system.`,
      },
    ]);

    if (insertError) {
      console.error("Error saving notification:", insertError);
      return res.status(500).json({
        success: false,
        message: "Email sent, but failed to save notification in database.",
      });
    }

    return res.json({
      success: true,
      queued: true,
      to: normalizedEmail,
      admission_id: user.admission_id,
      statusCode: response && response.statusCode,
      messageId,
      savedToDb: true,
    });
  } catch (err) {
    console.error(
      "Error sending email to user:",
      err && err.message ? err.message : err
    );
    if (err && err.response && err.response.body) {
      return res.status(500).json({
        success: false,
        message: "Failed to send email.",
        sendgrid_error: err.response.body,
      });
    }
    return res
      .status(500)
      .json({ success: false, message: "Failed to send email." });
  }
});

//get the total admissions
app.get("/total-admissions", async (req, res) => {
  const { count, error } = await supabase
    .from("form_responses")
    .select("*", { count: "exact", head: true });

  if (error) {
    return res.status(400).json({ error: error.message });
  }

  res.json({ total_admissions: count });
});


//===================================================================================
// ENROLMENT SYSTEM BACKEND
//===================================================================================

app.get("/roles", async (req, res) => {
  const { data, error } = await supabase.from("roles").select("*");
  if (error) return res.status(400).json({ error: error.message });
  res.json(data);
});

app.post("/roles", async (req, res) => {
  const { role_name } = req.body;

  if (!role_name) {
    return res.status(400).json({ error: "role_name is required" });
  }

  const { data, error } = await supabase
    .from("roles")
    .insert([{ role_name }])
    .select();

  if (error) return res.status(400).json({ error: error.message });
  res.status(201).json(data);
});

//======= users

app.post("/users", async (req, res) => {
  const { username } = req.body;
  const { password_hash } = req.body;
  const { role_id } = req.body;
  const { email } = req.body;

  if (!username || !password_hash || !role_id || !email) {
    return res.status(400).json({ error: "All fields are required" });
  }

  const { data, error } = await supabase
    .from("users")
    .insert([{ username, password_hash, role_id, email }])
    .select();

  if (error) return res.status(400).json({ error: error.message });
  res.status(201).json(data);
});

app.get("/users", async (req, res) => {
  const { data, error } = await supabase.from("users").select("*");
  if (error) return res.status(400).json({ error: error.message });
  res.json(data);
});

//======= students

app.get("/students", async (req, res) => {
  const { data, error } = await supabase.from("students").select("*");
  if (error) return res.status(400).json({ error: error.message });
  res.json(data);
});

app.post("/users", async (req, res) => {
  const { username } = req.body;
  const { password_hash } = req.body;
  const { role_id } = req.body;
  const { email } = req.body;

  if (!username || !password_hash || !role_id || !email) {
    return res.status(400).json({ error: "All fields are required" });
  }

  const { data, error } = await supabase
    .from("users")
    .insert([{ username, password_hash, role_id, email }])
    .select();

  if (error) return res.status(400).json({ error: error.message });
  res.status(201).json(data);
});

//======= departments

app.post("/departments", async (req, res) => {
  const { department_name } = req.body;
  const { department_code } = req.body;

  if (!department_name || !department_code) {
    return res.status(400).json({ error: "All fields are required" });
  }

  const { data, error } = await supabase
    .from("departments")
    .insert([{ department_name, department_code }])
    .select();

  if (error) return res.status(400).json({ error: error.message });
  res.status(201).json(data);
});

app.get("/departments", async (req, res) => {
  const { data, error } = await supabase.from("departments").select("*");
  if (error) return res.status(400).json({ error: error.message });
  res.json(data);
});

//======= programs

app.post("/programs", async (req, res) => {
  const { program_code } = req.body;
  const { program_name } = req.body;
  const { department_id } = req.body;

  if (!program_code || !program_name || !department_id) {
    return res.status(400).json({ error: "All fields are required" });
  }

  const { data, error } = await supabase
    .from("programs")
    .insert([{ program_code, program_name, department_id }])
    .select();

  if (error) return res.status(400).json({ error: error.message });
  res.status(201).json(data);
});

app.get("/programs", async (req, res) => {
  const { data, error } = await supabase.from("programs").select("*");
  if (error) return res.status(400).json({ error: error.message });
  res.json(data);
});

//======= students

app.post("/students", async (req, res) => {
  const { student_id } = req.body;
  const { user_id } = req.body;
  const { first_name } = req.body;
  const { last_name } = req.body;
  const {dob } = req.body;
  const { email } = req.body;
  const { program_id } = req.body;
  const { department_id } = req.body;
  const { year_level } = req.body;
  const { admission_year } = req.body;

  if( !student_id || !user_id || !first_name || !last_name || !dob || !email || !program_id || !department_id || !year_level || !admission_year ) {
    return res.status(400).json({ error: "All fields are required" });
  }

  const { data, error } = await supabase
    .from("students")
    .insert([{ student_id, user_id, first_name, last_name, dob, email, program_id, department_id, year_level, admission_year }])
    .select();

  if (error) return res.status(400).json({ error: error.message });
  res.status(201).json(data);
});

app.get("/,students", async (req, res)=>{
  const {data}=await supabase
  .from("students")
  .select("*");
  if(error) return res.status(400).json({ error: error.message });
  res.json(data);
});

//======= semesters

app.get("/semesters", async (req, res)=>{
  const {data, error} = await supabase
  .from ("semesters")
  .select("*");
  if(error) return res.status(400).json({error:error.message});
  res.json(data);
});

app.post("/semesters", async (req, res)=>{
  const {semester_name}=req.body;
  const {school_year}=req.body;
  const {start_date} = req.body;
  const {end_date} = req.body;

  if(!semester_name || !school_year || !start_date || !end_date){
    return res.status(400).json({error:"All fields are required"});
  }
  
  const {data, error} = await supabase
  .from("semesters")
  .insert([{semester_name, school_year, start_date, end_date}])
  .select();
  
  if(error) return res.status(400).json({error:error.message});
  res.status(201).json(data);
})

//======= course-subjects

app.get("/course-subjects", async (req, res)=>{
  const {data, error} = await supabase
  .from("course_subjects")
  .select("*");
  if(error) return res.status(400).json({error: error.messafe});
  res.json(data);
});

app.post("/course-subjects", async (req, res)=>{
  const {program_id} = req.body;
  const {subject_code} = req.body;
  const {subject_name} = req.body;
  const {year_level} = req.body;
  const {pre_requisite_id} = req.body;
  const {semester_id} = req.body;

  if(!program_id || !subject_code || !subject_name || !year_level || pre_requisite_id || !semester_id){
    return res.status(400).json({error: "All fields are required"});
  }

  const {data, error} = await supabase
  .from("course_subjects")
  .insert([{program_id, subject_code, subject_name, year_level, pre_requisite_id, semester_id}])
  .select();

  if(error) return res.status(400).json({error: error.message});
  res.status(201).json(data);
});

// Start server
app.listen(port, "0.0.0.0", () => {
  console.log(`Server running on port ${port}`);
  console.log(`Supabase connected to: ${SUPABASE_URL}`);
});
