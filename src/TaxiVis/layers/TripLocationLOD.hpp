#ifndef TRIP_LOCATION_LOD_HPP
#define TRIP_LOCATION_LOD_HPP
#include "TripLocation.hpp"

class GeographicalViewWidget;

class TripLocationLOD : public TripLocation
{
  Q_OBJECT
public:
  TripLocationLOD(GeographicalViewWidget *mw);

  bool lodEnabled();
  void setLodEnabled(bool b);

  // Trips drawn at most at a zoom level while level of detail is on.
  static int tripLimit(double zoomLevel);
  int tripCount() const { return int(vertices.size()/4); }
  int drawnTripCount() const;

protected:
  void buildLocations();
  void renderGL();

  bool lod;
};

#endif
