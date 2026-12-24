#include "TimeExplorationDialog.hpp"
#include "ui_TimeExplorationDialog.h"
#include "QMapTileWidget.hpp"
#include "coordinator.h"
#include "layers/HeatMap.hpp"
#include "GroupRepository.h"
#include "util/colorbar.h"
#include <QPainter>
#include <QPointer>

// The heat maps share one scale, so it is drawn once beside them, not over a map.
class ColorBarStrip : public QWidget
{
public:
  ColorBarStrip(HeatMap *hm, QWidget *parent) : QWidget(parent), heatMap(hm)
  {
    setObjectName("colorBarStrip");
    setFixedWidth(105);
    setMinimumHeight(340);
    connect(hm, &HeatMap::colorBarChanged, this, [this] { update(); });
  }
protected:
  void paintEvent(QPaintEvent *)
  {
    QPainter painter(this);
    painter.fillRect(rect(), QColor(230, 230, 227)); // like the map: the labels are dark
    if (heatMap && heatMap->isEnabled()) heatMap->getColorBar()->paint(&painter);
  }
private:
  QPointer<HeatMap> heatMap;
};

TimeExplorationDialog::TimeExplorationDialog(QWidget *parent)
    : QDialog(parent),
      ui(new Ui::TimeExplorationDialog),
      valuesUpdated(0)
{
  this->coordinator = new Coordinator(this);
  this->ui->setupUi(this);
  // Most of the height goes to the maps; the plots keep their minimum.
  this->ui->splitter->setSizes({520, 260});
  this->ui->splitter->setStretchFactor(0, 3);
  this->ui->splitter->setStretchFactor(1, 1);
}

TimeExplorationDialog::~TimeExplorationDialog()
{
  for (int i=0; i<this->geoWidgets.count(); i++) {
    auto widget = geoWidgets.at(i);
    auto trips = widget->getSelectedTrips();
    auto graph = widget->getSelectionGraph();
    delete widget;
    delete trips;
    delete graph;
  }
  delete ui->timeSeriesWidget;
  delete ui->histogramWidget;
  delete ui->scatterPlotWidget;
  delete this->ui;
  delete this->coordinator;
}

void TimeExplorationDialog::addGeoWidget(QDateTime startTime, QDateTime endTime, SelectionGraph *graph, const KdTrip::TripSet &inTrips)
{
  KdTrip::TripSet *trips = new KdTrip::TripSet(inTrips);
  SelectionGraph *selectionGraph = new SelectionGraph();
  selectionGraph->assign(graph);
  
  GeographicalViewWidget *geoWidget = new GeographicalViewWidget(this);
  this->geoWidgets.append(geoWidget);  
  this->ui->mainLayout->addWidget(geoWidget, 1);
  this->coordinator->addMapWidget(geoWidget);
  geoWidget->setCoordinator(this->coordinator);
  geoWidget->setSelectionTime(startTime, endTime);
  geoWidget->setSelectionTimeColor(GroupRepository::getInstance().getQColor(this->geoWidgets.count()));
  geoWidget->setSelectedTripsRepository(trips);
  geoWidget->setSelectionGraph(selectionGraph);
  geoWidget->showSelectionTime(true);
  
  HeatMap *hm = dynamic_cast<HeatMap*>(geoWidget->mapView()->getRenderingLayer(0));
  hm->showColorBar(false);
  if (this->geoWidgets.count()==1)
    this->ui->mainLayout->insertWidget(0, new ColorBarStrip(hm, this));
  hm->setEnabled(true);
  this->connect(hm, SIGNAL(maxValueUpdated(float)), this, SLOT(maxValueUpdated(float)));
  
  geoWidget->mapView()->getRenderingLayer(1)->setEnabled(false);
  
  geoWidget->emitDatasetUpdated();  
}

void TimeExplorationDialog::setPlotSelection(QDateTime startTime, QDateTime endTime, SelectionGraph *graph, KdTrip::TripSet *inTrips)
{
  plotTrips = *inTrips;
  plotGraph.assign(graph);
  inTrips = &plotTrips;
  graph = &plotGraph;
  this->ui->timeSeriesWidget->setSelectedTripsRepository(inTrips);
  this->ui->timeSeriesWidget->setSelectionGraph(graph);
  this->ui->timeSeriesWidget->setDateTimes(startTime, endTime);
  this->ui->timeSeriesWidget->recomputePlots();

  //
  this->ui->scatterPlotWidget->setSelectedTripsRepository(inTrips);
  this->ui->scatterPlotWidget->setSelectionGraph(graph);
  this->ui->scatterPlotWidget->recomputePlots();

  //
  this->ui->histogramWidget->setSelectedTripsRepository(inTrips);
  this->ui->histogramWidget->setSelectionGraph(graph);
  this->ui->histogramWidget->recomputePlots();
}

void TimeExplorationDialog::setMapView(QPointF center, int zoomLevel)
{
  for (int i=0; i<this->geoWidgets.count(); i++)
    this->geoWidgets.at(i)->mapView()->setView(center, zoomLevel);
}

void TimeExplorationDialog::maxValueUpdated(float value)
{
  valuesUpdated = (valuesUpdated+1)%this->geoWidgets.count();
  if (!valuesUpdated) {
    float maxValue = 0;
    for (int i=0; i<this->geoWidgets.count(); i++) {
      HeatMap *hm = dynamic_cast<HeatMap*>(this->geoWidgets.at(i)->mapView()->getRenderingLayer(0));
      if (hm->getMaxValue()>maxValue)
        maxValue = hm->getMaxValue();
    }
    for (int i=0; i<this->geoWidgets.count(); i++) {
      HeatMap *hm = dynamic_cast<HeatMap*>(this->geoWidgets.at(i)->mapView()->getRenderingLayer(0));
      hm->setMaxValue(maxValue);
      if (hm->isNormalized())
        this->geoWidgets.at(i)->repaintContents();
    }
  }
}
