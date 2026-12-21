"""Refresh Orbital Explorer's satellite data from CelesTrak."""

import csv
import requests

from datetime import datetime
from io import StringIO
from pathlib import Path


# --------------------------------------------------
# Configuration
# --------------------------------------------------
# CelesTrak's General Perturbations (GP) API endpoint.
URL = "https://celestrak.org/NORAD/elements/gp.php"

# Find repo root directory runs script anywhere.
ROOT = Path(__file__).resolve().parents[1]

# Location of our existing satellite data.
CSV_FILE = ROOT / "data/orbital-explorer/satellites.csv"

# --------------------------------------------------
# Download orbital data from CelesTrak
# --------------------------------------------------

def download_catalog():
    """Download the latest active satellite catalog."""

    # Define our API query parameters.
    params = {
        "GROUP": "active",
        "FORMAT": "csv"
    }

    # Identify our application to CelesTrak.
    headers = {
        "User-Agent": "OpenScientific/1.0"
    }

    # HTTP GET to CelesTrak.
    # Requests handles URL encoding and gzip decompression.
    # Sets a timeout
    response = requests.get(
        URL,
        params=params,
        headers=headers,
        timeout=60,
        allow_redirects=False
    )

    # Only accept a successful HTTP 200 response.
    # Stop execution on errors or redirects to respect
    # CelesTrak's usage policy.
    if response.status_code != 200:
        raise RuntimeError(
            f"CelesTrak returned HTTP {response.status_code}"
        )

    # Convert the downloaded bytes into a Python string.
    # utf-8-sig also removes an optional byte order mark (BOM).
    return response.content.decode("utf-8-sig")

# --------------------------------------------------
# Parse and filter satellite records
# --------------------------------------------------

def read_records(text, wanted=None):
    """Parse CSV data and optionally filter satellites by NORAD ID."""

    # StringIO allows us to treat a string like an open file.
    # DictReader converts each CSV row into a dictionary.
    reader = csv.DictReader(StringIO(text))

    # Create an empty dictionary to store satellite records.
    records = {}

    # Iterate through every row in the CSV.
    for row in reader:

        # Retrieve the satellite's unique NORAD catalog number.
        sat_id = row["NORAD_CAT_ID"]

        # If a collection of desired satellite IDs was provided,
        # skip any satellites outside that collection.
        if wanted is not None and sat_id not in wanted:
            continue

        # Reject duplicate satellite records.
        if sat_id in records:
            raise ValueError(f"Duplicate NORAD ID: {sat_id}")

        # Reject records containing missing or extra columns.
        if None in row or not all(row.values()):
            raise ValueError(f"Malformed record for NORAD ID: {sat_id}")

        # Store the satellite's data using its NORAD ID as the key.
        records[sat_id] = row

    # Return the original CSV column names and satellite records.
    return reader.fieldnames, records


# --------------------------------------------------
# Main program
# --------------------------------------------------

def main():

    # Read our existing satellite CSV file.
    # This file determines which satellites we want to track.
    fields, fleet = read_records(
        CSV_FILE.read_text(encoding="utf-8-sig")
    )

    # Stop if our existing satellite file is unexpectedly empty.
    if not fleet:
        raise ValueError("The local satellite list is empty")

    # Download the latest orbital data from CelesTrak.
    catalog = download_catalog()

    # Filter the downloaded catalog using our existing NORAD IDs.
    # This prevents us from storing thousands of unrelated satellites.
    new_fields, latest = read_records(catalog, fleet.keys())

    # Ensure CelesTrak hasn't changed its CSV column structure.
    if new_fields != fields:
        raise ValueError("Unexpected CelesTrak CSV header")

    # Compare the two collections of NORAD IDs.
    # Any IDs remaining after subtraction are missing satellites.
    missing = fleet.keys() - latest.keys()

    # Abort the update if any of our satellites are missing.
    # This protects our existing CSV against incomplete downloads.
    if missing:
        raise ValueError(f"Missing NORAD IDs: {sorted(missing)}")

    # Keep track of how many satellites receive updated data.
    updated = 0

    # Iterate through our existing satellite records.
    for sat_id, old in fleet.items():

        # Retrieve the corresponding record from CelesTrak.
        new = latest[sat_id]

        # Verify that both records refer to the same spacecraft
        # by comparing their international designators.
        if new["OBJECT_ID"] != old["OBJECT_ID"]:
            raise ValueError(
                f"Spacecraft mismatch for NORAD ID: {sat_id}"
            )

        # Convert the epoch strings into datetime objects.
        # EPOCH represents the reference time of the orbital elements.
        old_epoch = datetime.fromisoformat(old["EPOCH"])
        new_epoch = datetime.fromisoformat(new["EPOCH"])

        # Only replace the existing orbital elements if
        # CelesTrak has provided a more recent epoch.
        if new_epoch > old_epoch:
            fleet[sat_id] = new
            updated += 1

    # Exit successfully if no newer orbital data is available.
    if updated == 0:
        print("No newer orbital data available.")
        return

    # --------------------------------------------------
    # Save the updated satellite data
    # --------------------------------------------------

    # Create a temporary file path in the same directory.
    # This protects our original CSV if writing is interrupted.
    temp = CSV_FILE.with_suffix(".csv.tmp")

    # Open the temporary file in write mode.
    with temp.open("w", encoding="utf-8", newline="") as f:

        # Create a CSV writer using the original column order.
        # Use Unix line endings for consistency across platforms.
        writer = csv.DictWriter(
            f,
            fieldnames=fields,
            lineterminator="\n"
        )

        # Write the CSV column names.
        writer.writeheader()

        # Write all updated satellite records.
        writer.writerows(fleet.values())

    # Replace the original CSV only after writing completes.
    temp.replace(CSV_FILE)

    # Display an update summary in the terminal or Actions logs.
    print(f"Updated {updated} of {len(fleet)} satellites.")


# --------------------------------------------------
# Program entry point
# --------------------------------------------------

# Execute main() only when this script is run directly.
# This allows other Python scripts and unit tests to import
# our functions without automatically downloading orbital data.
if __name__ == "__main__":
    main()
