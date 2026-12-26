import { SchoolClass, Track } from './types.js';

export interface ParsedStudentImportRow {
  rowNumber: number;
  admissionNumber: string;
  surname: string;
  firstName: string;
  gender: 'M' | 'F';
  className: string;
  classId: string;
  armName: string;
  track: Track;
  guardianName: string;
  guardianPhone: string;
  guardianEmail: string;
}

export interface ImportRowError {
  rowNumber: number;
  field: string;
  message: string;
}

export function validateStudentImportRows(
  rawRows: Array<Record<string, string>>,
  classes: SchoolClass[],
  existingAdmissionNumbers: Set<string>
): {
  validRows: ParsedStudentImportRow[];
  errors: ImportRowError[];
  canCommit: boolean;
} {
  const errors: ImportRowError[] = [];
  const validRows: ParsedStudentImportRow[] = [];
  const classMap = new Map(classes.map((c) => [c.name.toLowerCase(), c]));
  const seenAdmissions = new Set<string>();

  rawRows.forEach((raw, idx) => {
    const rowNumber = idx + 2; // +1 header, +1 1-indexed
    const admissionNumber = (raw.admission_number || raw.admissionNumber || '').trim().toUpperCase();
    const surname = (raw.surname || '').trim();
    const firstName = (raw.first_name || raw.firstName || '').trim();
    const genderRaw = (raw.gender || '').trim().toUpperCase();
    const className = (raw.class || raw.className || '').trim();
    const armName = (raw.arm || raw.armName || 'A').trim();
    const trackRaw = (raw.track || '').trim().toLowerCase();
    const guardianName = (raw.guardian_name || raw.guardianName || '').trim();
    const guardianPhone = (raw.guardian_phone || raw.guardianPhone || '').trim();
    const guardianEmail = (raw.guardian_email || raw.guardianEmail || '').trim();

    let hasRowError = false;
    const fail = (field: string, message: string) => {
      errors.push({ rowNumber, field, message });
      hasRowError = true;
    };

    if (!admissionNumber) fail('admission_number', 'Admission number is required.');
    else if (existingAdmissionNumbers.has(admissionNumber)) fail('admission_number', `"${admissionNumber}" already exists.`);
    else if (seenAdmissions.has(admissionNumber)) fail('admission_number', `Duplicate "${admissionNumber}" inside file.`);
    seenAdmissions.add(admissionNumber);

    if (!surname) fail('surname', 'Surname is required.');
    if (!firstName) fail('first_name', 'First name is required.');
    if (genderRaw !== 'M' && genderRaw !== 'F') fail('gender', 'Gender must be M or F.');

    const matchedClass = classMap.get(className.toLowerCase());
    if (!matchedClass) {
      fail('class', `Unknown class "${className}". Available: ${classes.map((c) => c.name).join(', ')}.`);
    }

    if (!guardianName) fail('guardian_name', 'Guardian name is required.');
    if (!guardianPhone || guardianPhone.replace(/\D/g, '').length < 10) {
      fail('guardian_phone', 'Valid guardian phone number is required.');
    }

    const validTracks: Track[] = [Track.JUNIOR, Track.SCIENCE, Track.ARTS, Track.COMMERCIAL];
    const track = validTracks.includes(trackRaw as Track)
      ? (trackRaw as Track)
      : matchedClass?.levelBand === 'junior'
        ? Track.JUNIOR
        : Track.SCIENCE;

    if (!hasRowError && matchedClass) {
      validRows.push({
        rowNumber,
        admissionNumber,
        surname,
        firstName,
        gender: genderRaw as 'M' | 'F',
        className: matchedClass.name,
        classId: matchedClass.id,
        armName,
        track,
        guardianName,
        guardianPhone,
        guardianEmail,
      });
    }
  });

  // Strict atomic import: if ANY row has an error, nothing partial is allowed to commit.
  return {
    validRows,
    errors,
    canCommit: errors.length === 0 && validRows.length > 0,
  };
}
