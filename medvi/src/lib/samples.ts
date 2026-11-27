// Built-in sample documents. Every personal detail here is fake.
const PATIENT = `Patient Name: Ramesh Kumar Reddy
Age: 62 Years / Male
Phone: 9876543210
Email: ramesh.reddy@example.com
Aadhaar No: 2345 6789 0124
Address: Plot 12, Road No 5, Hyderabad 500001`;

export const SAMPLE_REPORT = `${PATIENT}

LAB REPORT
Haemoglobin: 9.1 g/dL (13.0-17.0) LOW
Total WBC: 11800 (4000-11000) HIGH
Platelets: 2.1 lakh (1.5-4.1) Normal
RBC: 3.4 (4.5-5.5) LOW
MCV: 78 (83-101) LOW
Fasting Blood Sugar: 142 mg/dL (70-100) HIGH
HbA1c: 7.4% (below 5.7) HIGH
Serum Creatinine: 1.4 (0.7-1.3) HIGH
Total Cholesterol: 228 (below 200) HIGH
Vitamin B12: 180 (211-911) LOW`;

export const SAMPLE_PRESCRIPTION = `${PATIENT}

PRESCRIPTION
Tab. Ecosprin 75 mg 1-0-0
Tab. Warf 5 mg 0-0-1
Tab. Glycomet 500 mg 1-0-1
Tab. Pantop 40 mg 1-0-0
Tab. Dolo 650 mg SOS`;

// A second report for the "compare two reports" sample. Same fake patient.
export const SAMPLE_REPORT_AFTER = `${PATIENT}

LAB REPORT (5 days later)
Haemoglobin: 10.4 g/dL (13.0-17.0) LOW
Total WBC: 10200 (4000-11000) Normal
Platelets: 2.1 lakh (1.5-4.1) Normal
RBC: 3.9 (4.5-5.5) LOW
MCV: 80 (83-101) LOW
Fasting Blood Sugar: 118 mg/dL (70-100) HIGH
HbA1c: 6.9% (below 5.7) HIGH
Serum Creatinine: 1.5 (0.7-1.3) HIGH
Total Cholesterol: 205 (below 200) HIGH
Vitamin B12: 240 (211-911) Normal`;
